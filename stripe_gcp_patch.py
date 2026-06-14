#!/usr/bin/env python3
"""
Ajoute les routes Stripe dans app_router.py sur le serveur GCP.
À exécuter localement puis copier le résultat sur le serveur.
"""

STRIPE_ROUTES = '''
# ── STRIPE PAYMENT GATEWAY ⚡ ──────────────────────────────────────────────────
import os as _os
import stripe as _stripe
import logging as _logging
from fastapi import Request as _Request

_stripe.api_key = _os.environ.get("STRIPE_SECRET_KEY", "")

_GEM_LOTS_STRIPE = [
    {"gems": 5,  "price_usd": 25,  "amount_cents": 2500},
    {"gems": 10, "price_usd": 45,  "amount_cents": 4500},
    {"gems": 20, "price_usd": 85,  "amount_cents": 8500},
    {"gems": 50, "price_usd": 200, "amount_cents": 20000},
]
_UNLIMITED_CENTS = 29900


class StripeIntentBody(BaseModel):
    product_type: str   # "gems" | "unlimited"
    lot_index: Optional[int] = None


@router.post("/stripe/create-intent")
def stripe_create_intent(data: StripeIntentBody, user=Depends(get_current_user)):
    """Crée un PaymentIntent Stripe — retourne client_secret pour le Payment Sheet."""
    if not _stripe.api_key:
        raise HTTPException(503, "Stripe non configuré — contactez le support.")

    if data.product_type == "gems":
        idx = data.lot_index if data.lot_index is not None else 0
        if idx < 0 or idx >= len(_GEM_LOTS_STRIPE):
            raise HTTPException(400, "Lot invalide")
        lot = _GEM_LOTS_STRIPE[idx]
        amount = lot["amount_cents"]
        description = f"{lot['gems']} Gems — Marcus Vance Network"
        metadata = {"product": "gems", "lot_index": str(idx), "user_id": str(user["id"])}
    elif data.product_type == "unlimited":
        amount = _UNLIMITED_CENTS
        description = "Acces Illimite a Vie — Marcus Vance Network"
        metadata = {"product": "unlimited", "user_id": str(user["id"])}
    else:
        raise HTTPException(400, "Produit inconnu")

    try:
        intent = _stripe.PaymentIntent.create(
            amount=amount,
            currency="usd",
            description=description,
            metadata=metadata,
            automatic_payment_methods={"enabled": True},
        )
        return {"client_secret": intent.client_secret}
    except Exception as exc:
        _logging.error("Stripe create_intent error: %s", exc)
        raise HTTPException(500, "Erreur Stripe — réessayez.")


class StripeConfirmBody(BaseModel):
    product_type: str
    lot_index: Optional[int] = None


@router.post("/stripe/confirm")
def stripe_confirm(data: StripeConfirmBody, user=Depends(get_current_user)):
    """
    Accordé après succès côté frontend.
    En production: le webhook Stripe est la source de vérité.
    """
    uid = user["id"]
    if data.product_type == "gems":
        idx = data.lot_index if data.lot_index is not None else 0
        if idx < 0 or idx >= len(_GEM_LOTS_STRIPE):
            raise HTTPException(400, "Lot invalide")
        gems = _GEM_LOTS_STRIPE[idx]["gems"]
        new_balance = db.add_gems(uid, gems, f"stripe_purchase_lot_{idx}")
        return {"ok": True, "gems_added": gems, "balance": new_balance}
    elif data.product_type == "unlimited":
        result = db.activate_unlimited(uid)
        return result
    raise HTTPException(400, "Produit inconnu")


@router.post("/stripe/webhook")
async def stripe_webhook(request: _Request):
    """
    Webhook Stripe — source de vérité pour les paiements.
    URL à configurer dans le dashboard Stripe:
    https://lnsgroup.dev/api/stripe/webhook
    """
    webhook_secret = _os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")

    if not webhook_secret:
        return {"ok": True, "note": "webhook_secret non configuré"}

    try:
        event = _stripe.Webhook.construct_event(payload, sig, webhook_secret)
    except ValueError:
        raise HTTPException(400, "Invalid payload")
    except _stripe.error.SignatureVerificationError:
        raise HTTPException(400, "Invalid signature")

    if event["type"] == "payment_intent.succeeded":
        intent = event["data"]["object"]
        meta = intent.get("metadata", {})
        uid = meta.get("user_id")
        product = meta.get("product")
        if uid and product == "gems":
            lot_idx = int(meta.get("lot_index", 0))
            gems = _GEM_LOTS_STRIPE[lot_idx]["gems"] if lot_idx < len(_GEM_LOTS_STRIPE) else 0
            db.add_gems(uid, gems, f"stripe_webhook_lot_{lot_idx}")
        elif uid and product == "unlimited":
            db.activate_unlimited(uid)

    return {"ok": True}
'''

print(STRIPE_ROUTES)
