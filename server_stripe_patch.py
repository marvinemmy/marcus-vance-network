"""
Routes Stripe à ajouter dans app_router.py sur GCP.
Copier ce fichier vers /tmp/stripe_routes.py et l'intégrer dans app_router.py.

PRÉREQUIS GCP:
  pip install stripe
  export STRIPE_SECRET_KEY=sk_live_...
"""

STRIPE_ROUTES_CODE = '''
import os
import stripe as _stripe

STRIPE_SECRET_KEY = os.environ.get("STRIPE_SECRET_KEY", "")
_stripe.api_key = STRIPE_SECRET_KEY

GEM_LOTS = [
    {"gems": 5,  "price_usd": 25,  "label": "Starter"},
    {"gems": 10, "price_usd": 45,  "label": "Standard"},
    {"gems": 20, "price_usd": 85,  "label": "Pro"},
    {"gems": 50, "price_usd": 200, "label": "Elite"},
]
UNLIMITED_PRICE_USD = 299


@router.post("/api/stripe/create-intent")
async def stripe_create_intent(payload: dict, user=Depends(get_current_user)):
    """Crée un PaymentIntent Stripe et retourne le client_secret."""
    product_type = payload.get("product_type")  # "gems" | "unlimited"

    if product_type == "gems":
        lot_idx = payload.get("lot_index", 0)
        if lot_idx < 0 or lot_idx >= len(GEM_LOTS):
            raise HTTPException(status_code=400, detail="Lot invalide")
        lot = GEM_LOTS[lot_idx]
        amount_cents = lot["price_usd"] * 100
        description = f"{lot['gems']} Gems — Marcus Vance Network"
        metadata = {"product": "gems", "lot_index": str(lot_idx), "user_id": str(user["id"])}
    elif product_type == "unlimited":
        amount_cents = UNLIMITED_PRICE_USD * 100
        description = "Accès Illimité à Vie — Marcus Vance Network"
        metadata = {"product": "unlimited", "user_id": str(user["id"])}
    else:
        raise HTTPException(status_code=400, detail="Produit inconnu")

    try:
        intent = _stripe.PaymentIntent.create(
            amount=amount_cents,
            currency="usd",
            description=description,
            metadata=metadata,
            automatic_payment_methods={"enabled": True},
        )
        return {"client_secret": intent.client_secret}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/stripe/confirm")
async def stripe_confirm(payload: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """
    Appelé par le frontend après succès du payment sheet.
    Accorde les gems ou l'accès illimité.
    NOTE: En production, préférer le webhook Stripe pour la sécurité.
    """
    product_type = payload.get("product_type")
    user_id = user["id"]

    if product_type == "gems":
        lot_idx = payload.get("lot_index", 0)
        if lot_idx < 0 or lot_idx >= len(GEM_LOTS):
            raise HTTPException(status_code=400, detail="Lot invalide")
        lot = GEM_LOTS[lot_idx]
        gems_to_add = lot["gems"]
        # Ajouter les gems dans la DB
        db.execute(
            "UPDATE users SET gems = COALESCE(gems, 0) + ? WHERE id = ?",
            (gems_to_add, user_id)
        )
        db.commit()
        cur = db.execute("SELECT COALESCE(gems, 0) FROM users WHERE id = ?", (user_id,))
        row = cur.fetchone()
        new_balance = row[0] if row else gems_to_add
        return {"ok": True, "gems_added": gems_to_add, "balance": new_balance}

    elif product_type == "unlimited":
        db.execute(
            "UPDATE users SET plan = 'unlimited', is_unlimited = 1 WHERE id = ?",
            (user_id,)
        )
        db.commit()
        return {"ok": True, "plan": "unlimited"}

    raise HTTPException(status_code=400, detail="Produit inconnu")


@router.post("/api/stripe/webhook")
async def stripe_webhook(request: Request):
    """
    Webhook Stripe — source de vérité pour les paiements réussis.
    Configurer dans le dashboard Stripe : endpoint = https://lnsgroup.dev/api/stripe/webhook
    """
    webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    payload_bytes = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    try:
        event = _stripe.Webhook.construct_event(payload_bytes, sig_header, webhook_secret)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid payload")
    except _stripe.error.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")

    if event["type"] == "payment_intent.succeeded":
        intent = event["data"]["object"]
        meta = intent.get("metadata", {})
        user_id = meta.get("user_id")
        product = meta.get("product")

        if not user_id or not product:
            return {"ok": True}

        # Connexion DB
        import sqlite3
        db_path = "/home/User/elise_memory/marcus_vance.db"
        conn = sqlite3.connect(db_path)
        try:
            if product == "gems":
                lot_idx = int(meta.get("lot_index", 0))
                gems_to_add = GEM_LOTS[lot_idx]["gems"] if lot_idx < len(GEM_LOTS) else 0
                conn.execute(
                    "UPDATE users SET gems = COALESCE(gems, 0) + ? WHERE id = ?",
                    (gems_to_add, user_id)
                )
            elif product == "unlimited":
                conn.execute(
                    "UPDATE users SET plan = \'unlimited\', is_unlimited = 1 WHERE id = ?",
                    (user_id,)
                )
            conn.commit()
        finally:
            conn.close()

    return {"ok": True}
'''

print(STRIPE_ROUTES_CODE)
