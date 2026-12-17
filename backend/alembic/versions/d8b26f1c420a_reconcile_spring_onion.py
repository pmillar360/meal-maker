"""Reconcile the spring onion alias while retaining existing references."""
from alembic import op
import sqlalchemy as sa

revision = "d8b26f1c420a"
down_revision = "a24f972c8b16"
branch_labels = None
depends_on = None


def upgrade():
    db = op.get_bind()
    ids = dict(db.execute(sa.text(
        "SELECT lookup_key, id FROM ingredients WHERE lookup_key IN ('spring onion', 'green onion')"
    )).all())
    if "spring onion" not in ids:
        return
    if "green onion" not in ids:
        db.execute(sa.text("UPDATE ingredients SET lookup_key='green onion', name='green onion' WHERE id=:old"),
                   {"old": ids["spring onion"]})
        return
    params = {"old": ids["spring onion"], "target": ids["green onion"]}
    for table in ("recipe_ingredient", "ingredient_sources", "fridge_items"):
        db.execute(sa.text(f"UPDATE {table} SET ingredient_id=:target WHERE ingredient_id=:old"), params)
    db.execute(sa.text("DELETE FROM ingredients WHERE id=:old"), params)


def downgrade():
    # Original assignments cannot be reconstructed after merging the two identities.
    pass
