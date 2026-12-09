"""The sales managers' pipeline sheet, both ways (9 Dec 2026, owner: "pull all the data from here and push all the data
here"; "sheet wins"). backend/grip_sync.py.

grip_sheet_rows: the sheet's opportunity rows as last pulled (tab, row) with the deal each was matched to (null = none)
and how (number, name, only-one); the push writes back to these rows. grip_sheet_sync: one row, when it was last pulled
and pushed, and the last pull's report.
"""
from alembic import op

revision = '0024'
down_revision = '0023'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    create table grip_sheet_rows (
        tab text not null,
        row int not null,
        name text not null,
        probability text,
        value numeric,
        week text,
        deal_id text,
        matched text check (matched in ('number', 'name', 'only-one')),
        primary key (tab, row)
    );
    create index grip_sheet_rows_deal on grip_sheet_rows (deal_id) where deal_id is not null;
    create table grip_sheet_sync (
        id int primary key check (id = 1),
        pulled_at timestamptz,
        pushed_at timestamptz,
        report jsonb
    );
    """)


def downgrade():
    op.execute('drop table grip_sheet_rows; drop table grip_sheet_sync;')
