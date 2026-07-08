"""
test_backend_sync.py — Sync des crédits P2P → backend (Supabase).

CRITIQUE : un crédit = de la valeur. La sync ne doit JAMAIS perdre ni
double-compter un crédit. On prouve, avec un client HTTP entièrement moqué
(aucun réseau, déterministe) :

  (a) le backoff de retry croît exponentiellement et est BORNÉ ;
  (b) sur échec réseau/serveur, les crédits ne sont PAS perdus (solde local
      intact + re-tentés à la prochaine sync) ;
  (c) pas de double-comptage sur retry réussi (la sync pousse un SNAPSHOT
      absolu du solde, pas un incrément → re-pousser est idempotent).

Aucune API inventée : on teste les fonctions RÉELLES de backend_sync.py
(`sync_backoff`, `sync_once`, `sync_once_with_retry`, `push_score`,
`credits_to_score`).
"""
import json
from unittest.mock import patch

import backend_sync as bs


# ── (a) Backoff exponentiel borné (fonction pure) ──────────────────────────

class TestSyncBackoff:

    def test_croissance_exponentielle(self):
        base = bs.SYNC_BACKOFF_BASE
        assert bs.sync_backoff(1) == base
        assert bs.sync_backoff(2) == base * 2
        assert bs.sync_backoff(3) == base * 4
        assert bs.sync_backoff(4) == base * 8

    def test_equivalence_avec_ancien_calcul_inline(self):
        # Ancien code inline : delay=5 ; delay*=2 à chaque tentative.
        # Donc attempt 1 -> 5, attempt 2 -> 10, attempt 3 -> 20 ...
        delay = bs.SYNC_BACKOFF_BASE
        for attempt in range(1, 6):
            assert bs.sync_backoff(attempt) == delay
            delay *= 2 if delay * 2 <= bs.SYNC_BACKOFF_MAX else 1

    def test_plafonnement_au_max(self):
        assert bs.sync_backoff(100) == bs.SYNC_BACKOFF_MAX
        assert bs.sync_backoff(1000) <= bs.SYNC_BACKOFF_MAX

    def test_attempt_nul_ou_negatif_renvoie_base(self):
        assert bs.sync_backoff(0) == bs.SYNC_BACKOFF_BASE
        assert bs.sync_backoff(-3) == bs.SYNC_BACKOFF_BASE


# ── Helpers : credits.json local + creds factices + ledger serveur moqué ───

def _write_credits(tmp_path, balance: float):
    f = tmp_path / "credits.json"
    f.write_text(json.dumps({"balance": balance}), encoding="utf-8")
    return f


_FAKE_CREDS = {
    "access_token": "tok-abc",
    "refresh_token": "ref-xyz",
    "user_id": "user-123",
    "email": "node@example.com",
}


def _server_ledger(balance: float):
    """Fabrique un mock de _http_get renvoyant le ledger serveur borné
    (profiles.p2p_credits) sous la forme du tableau REST Supabase."""
    def _get(url, headers):
        return {
            "status_code": 200,
            "text": json.dumps([{"p2p_credits": balance}]),
            "json": [{"p2p_credits": balance}],
        }
    return _get


# ── (b) Échec : aucune perte de crédits ────────────────────────────────────

class TestNoCreditLossOnFailure:

    def test_solde_local_intact_apres_echec_reseau(self, tmp_path):
        """Une sync qui échoue ne touche JAMAIS le cache local credits.json."""
        credits_file = _write_credits(tmp_path, 250.0)

        # _http_patch lève -> simule une panne réseau totale sur le PUSH.
        def _boom(*a, **k):
            raise OSError("réseau down")

        with patch.object(bs, "CREDITS_FILE", credits_file), \
             patch.object(bs, "get_server_ledger_balance", lambda c: 250.0), \
             patch.object(bs, "_http_patch", _boom), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"):
            try:
                bs.sync_once(dict(_FAKE_CREDS))
            except Exception:
                pass

        # Le cache local est inchangé : rien n'est perdu.
        data = json.loads(credits_file.read_text(encoding="utf-8"))
        assert data["balance"] == 250.0

    def test_credits_retentes_a_la_prochaine_sync(self, tmp_path):
        """Après des échecs, la tentative suivante REPOUSSE le score courant
        (rejoué depuis le ledger serveur, pas abandonné)."""
        score_calls = {"n": 0}

        # 2 échecs serveur (500) sur le PUSH DU SCORE puis succès (204).
        # (on ne compte que les PATCH de score, pas ceux de hw_fingerprint)
        def _patch(url, headers, data):
            if "contribution_score" not in data:
                return {"status_code": 204, "text": "", "json": {}}
            score_calls["n"] += 1
            code = 500 if score_calls["n"] < 3 else 204
            return {"status_code": code, "text": "", "json": {}}

        with patch.object(bs, "get_server_ledger_balance", lambda c: 100.0), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"), \
             patch.object(bs.time, "sleep", lambda *_: None):  # pas d'attente réelle
            ok = bs.sync_once_with_retry(dict(_FAKE_CREDS), max_retries=3)

        assert ok is True               # fini par réussir
        assert score_calls["n"] == 3    # a bien re-tenté le score jusqu'au succès

    def test_echec_total_retourne_false(self, tmp_path):
        with patch.object(bs, "get_server_ledger_balance", lambda c: 42.0), \
             patch.object(bs, "_http_patch",
                          lambda *a, **k: {"status_code": 503, "text": "", "json": {}}), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"), \
             patch.object(bs.time, "sleep", lambda *_: None):
            ok = bs.sync_once_with_retry(dict(_FAKE_CREDS), max_retries=3)

        assert ok is False


# ── (c) Pas de double-comptage sur retry réussi ────────────────────────────

class TestNoDoubleCount:

    def test_push_est_un_snapshot_absolu_pas_un_increment(self, tmp_path):
        """push_score envoie contribution_score = SET(score), pas += score.
        Donc rejouer la même sync n'additionne rien : idempotent."""
        sent = []

        def _patch(url, headers, data):
            sent.append(dict(data))
            return {"status_code": 204, "text": "", "json": {}}

        with patch.object(bs, "get_server_ledger_balance", lambda c: 250.0), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"):
            # Trois syncs successives du MÊME ledger serveur.
            bs.sync_once(dict(_FAKE_CREDS))
            bs.sync_once(dict(_FAKE_CREDS))
            bs.sync_once(dict(_FAKE_CREDS))

        expected = bs.credits_to_score(250.0)
        # Chaque PATCH de score porte la MÊME valeur absolue — aucune accumulation.
        # (on ignore les PATCH hw_fingerprint, hors sujet crédits)
        scores = [p["contribution_score"] for p in sent if "contribution_score" in p]
        assert scores == [expected, expected, expected]

    def test_retry_apres_echec_pousse_la_meme_valeur(self, tmp_path):
        """Un retry réussi après un échec pousse exactement le même score :
        pas de double-comptage introduit par le mécanisme de retry."""
        sent = []
        calls = {"n": 0}

        def _patch(url, headers, data):
            calls["n"] += 1
            sent.append(dict(data))
            # 1er appel échoue (500), 2e réussit (204).
            return {"status_code": 500 if calls["n"] == 1 else 204, "text": "", "json": {}}

        with patch.object(bs, "get_server_ledger_balance", lambda c: 250.0), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"), \
             patch.object(bs.time, "sleep", lambda *_: None):
            ok = bs.sync_once_with_retry(dict(_FAKE_CREDS), max_retries=3)

        assert ok is True
        expected = bs.credits_to_score(250.0)
        # Les PATCH de score (échec puis succès) portent la même valeur absolue.
        scores = [p["contribution_score"] for p in sent if "contribution_score" in p]
        assert scores == [expected, expected]


# ── NON-FALSIFIABILITÉ : le score vient du ledger SERVEUR, pas du local ─────

class TestScoreFromServerLedgerNotLocal:

    def test_score_ignore_le_solde_local_forge(self, tmp_path):
        """Un credits.json LOCAL forgé à un solde énorme n'influence PAS le score
        poussé : celui-ci reflète le ledger SERVEUR borné (petit), pas le local."""
        # Local forgé à 999999 (débloquerait tout si on lui faisait confiance).
        forged = _write_credits(tmp_path, 999_999.0)
        sent = []

        def _patch(url, headers, data):
            sent.append(dict(data))
            return {"status_code": 204, "text": "", "json": {}}

        # Le SERVEUR ne reconnaît que 10 crédits (ledger borné).
        with patch.multiple(bs, SUPABASE_URL="https://x.supabase.co", SUPABASE_ANON_KEY="anon"), \
             patch.object(bs, "CREDITS_FILE", forged), \
             patch.object(bs, "_http_get", _server_ledger(10.0)), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"):
            ok = bs.sync_once(dict(_FAKE_CREDS))

        assert ok is True
        scores = [p["contribution_score"] for p in sent if "contribution_score" in p]
        # Score = celui du ledger serveur (10), JAMAIS celui du local forgé (999999→100).
        assert scores == [bs.credits_to_score(10.0)]
        assert scores != [bs.credits_to_score(999_999.0)]

    def test_serveur_injoignable_ne_pousse_rien(self, tmp_path):
        """Ledger serveur injoignable → sync_once renvoie False et NE PATCH
        AUCUN score (aucun repli sur le solde local forgeable)."""
        forged = _write_credits(tmp_path, 999_999.0)
        sent = []

        def _patch(url, headers, data):
            sent.append(dict(data))
            return {"status_code": 204, "text": "", "json": {}}

        # _http_get échoue (503) → get_server_ledger_balance renvoie None.
        with patch.object(bs, "CREDITS_FILE", forged), \
             patch.object(bs, "_http_get",
                          lambda url, headers: {"status_code": 503, "text": "down", "json": {}}), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "STATUS_FILE", tmp_path / "status.json"):
            ok = bs.sync_once(dict(_FAKE_CREDS))

        assert ok is False
        # Aucun score n'a été poussé.
        assert [p for p in sent if "contribution_score" in p] == []


# ── Lecture du ledger serveur borné ────────────────────────────────────────

class TestGetServerLedgerBalance:

    _CFG = dict(SUPABASE_URL="https://x.supabase.co", SUPABASE_ANON_KEY="anon")

    def _ctx(self):
        return patch.multiple(bs, **self._CFG)

    def test_lit_p2p_credits_du_tableau_rest(self):
        with self._ctx(), patch.object(bs, "_http_get", _server_ledger(37.0)):
            assert bs.get_server_ledger_balance(dict(_FAKE_CREDS)) == 37.0

    def test_tableau_vide_renvoie_zero(self):
        def _get(url, headers):
            return {"status_code": 200, "text": "[]", "json": []}
        with self._ctx(), patch.object(bs, "_http_get", _get):
            assert bs.get_server_ledger_balance(dict(_FAKE_CREDS)) == 0.0

    def test_erreur_serveur_renvoie_none(self):
        def _get(url, headers):
            return {"status_code": 500, "text": "boom", "json": {}}
        with self._ctx(), patch.object(bs, "_http_get", _get):
            assert bs.get_server_ledger_balance(dict(_FAKE_CREDS)) is None

    def test_401_refresh_puis_relit(self):
        calls = {"n": 0}

        def _get(url, headers):
            calls["n"] += 1
            if calls["n"] == 1:
                return {"status_code": 401, "text": "", "json": {}}
            return {"status_code": 200, "text": "[{\"p2p_credits\": 5}]",
                    "json": [{"p2p_credits": 5}]}

        with self._ctx(), patch.object(bs, "_http_get", _get), \
             patch.object(bs, "refresh_token", lambda c: {**c, "access_token": "tok-new"}):
            assert bs.get_server_ledger_balance(dict(_FAKE_CREDS)) == 5.0
        assert calls["n"] == 2

    def test_401_permanent_borne_et_renvoie_none(self):
        calls = {"n": 0}

        def _get(url, headers):
            calls["n"] += 1
            return {"status_code": 401, "text": "", "json": {}}

        with self._ctx(), patch.object(bs, "_http_get", _get), \
             patch.object(bs, "refresh_token", lambda c: {**c, "access_token": "tok-new"}):
            assert bs.get_server_ledger_balance(dict(_FAKE_CREDS)) is None
        # 1 appel initial + 1 seul re-essai après refresh = 2 (jamais plus).
        assert calls["n"] == 2


# ── 401 : refresh idempotent (pas de double-compte non plus) ───────────────

class TestTokenRefreshIdempotent:

    def test_401_refresh_puis_repush_meme_score(self, tmp_path):
        credits_file = _write_credits(tmp_path, 250.0)
        sent = []
        calls = {"n": 0}

        def _patch(url, headers, data):
            calls["n"] += 1
            sent.append(dict(data))
            return {"status_code": 401 if calls["n"] == 1 else 204, "text": "", "json": {}}

        with patch.object(bs, "CREDITS_FILE", credits_file), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "refresh_token", lambda c: {**c, "access_token": "tok-new"}):
            ok = bs.push_score(dict(_FAKE_CREDS), bs.credits_to_score(250.0), "node-1")

        assert ok is True
        expected = bs.credits_to_score(250.0)
        assert [p["contribution_score"] for p in sent] == [expected, expected]


# ── 401 PERMANENT : pas de boucle infinie (anti-épuisement ressources) ─────

class TestPermanent401DoesNotLoop:

    def test_401_permanent_ne_boucle_pas_et_retourne_false(self, tmp_path):
        """Un 401 DÉFINITIF (refresh OK mais token toujours rejeté) borne le
        nombre d'appels HTTP (≤ 2) puis renvoie échec — pas de récursion infinie."""
        credits_file = _write_credits(tmp_path, 250.0)
        calls = {"n": 0}

        # TOUJOURS 401, même après refresh — simule un token définitivement invalide.
        def _patch(url, headers, data):
            calls["n"] += 1
            return {"status_code": 401, "text": "permanent", "json": {}}

        # refresh_token "réussit" (renvoie des creds) mais ça n'aide pas → 401 persiste.
        with patch.object(bs, "CREDITS_FILE", credits_file), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "refresh_token", lambda c: {**c, "access_token": "tok-new"}):
            ok = bs.push_score(dict(_FAKE_CREDS), bs.credits_to_score(250.0), "node-1")

        assert ok is False
        # Borné : 1 appel initial + 1 seul re-essai après refresh = 2 (jamais plus).
        assert calls["n"] == 2
        # Crédits intacts : rejoués à la prochaine sync.
        assert json.loads(credits_file.read_text(encoding="utf-8"))["balance"] == 250.0

    def test_401_transitoire_reussit_toujours(self, tmp_path):
        """Un 401 TRANSITOIRE (refresh puis 204) doit toujours réussir : la borne
        ne casse pas le cas nominal du refresh de token."""
        credits_file = _write_credits(tmp_path, 100.0)
        calls = {"n": 0}

        def _patch(url, headers, data):
            calls["n"] += 1
            # 1er appel 401, le re-essai après refresh réussit.
            return {"status_code": 401 if calls["n"] == 1 else 204, "text": "", "json": {}}

        with patch.object(bs, "CREDITS_FILE", credits_file), \
             patch.object(bs, "_http_patch", _patch), \
             patch.object(bs, "refresh_token", lambda c: {**c, "access_token": "tok-new"}):
            ok = bs.push_score(dict(_FAKE_CREDS), bs.credits_to_score(100.0), "node-1")

        assert ok is True
        assert calls["n"] == 2  # un essai + un re-essai réussi
