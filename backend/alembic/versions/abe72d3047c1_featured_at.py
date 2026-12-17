"""Keep featured selection time separate from recipe content freshness."""
from alembic import op
import sqlalchemy as sa

revision = "abe72d3047c1"
down_revision = "d8b26f1c420a"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("recipes", sa.Column("featured_at", sa.DateTime()))
    op.execute("UPDATE recipes SET featured_at=last_updated WHERE is_featured")


def downgrade():
    op.drop_column("recipes", "featured_at")
