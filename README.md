# Meal Maker

Meal Maker is a full-stack web app that suggests recipes based on the ingredients a user already has on hand. The MVP focuses on quick meal discovery, simple filtering, recipe details, and a shopping list for missing items.

## MVP Scope

The current product plan includes the following core features:

- Users enter ingredients they already have on hand
- The app returns ingredient-based recipe suggestions
- A basic recipe database with roughly 50 to 100 starter recipes
- Filtering by meal type such as breakfast, lunch, dinner, and snacks
- Filtering by dietary needs such as vegetarian, vegan, and high-protein
- Support for user diet preferences and optional filtering by a specific ingredient to include
- Detailed recipe pages with ingredients, cooking instructions, cooking time, and servings
- A shopping list generator for ingredients users do not have yet

## Tech Stack

- Frontend: Next.js, React, and Tailwind CSS
- Backend: FastAPI, SQLAlchemy, Alembic, and PostgreSQL
- Local development fallback: SQLite can be used when a database URL is not configured
- Production deployment: set `DATABASE_URL` to a Postgres connection string, such as the Neon database used by Render
- Recipe sources include Spoonacular and TheMealDB.
- Optional rapid auth and storage alternative: Firebase

## Project Structure

- /frontend — Next.js application, route pages, reusable components, context, and API services
- /backend — FastAPI API, CRUD logic, ORM models, utilities, migrations, and tests

Implementation flow is organized as route handlers in the backend app layer, data operations in the CRUD layer, and shared support logic in utilities.

## Setup and Installation

### Prerequisites

- Node.js 26.13.1
- Python 3.13+
- uv (Python package/project manager)
- Docker Desktop running Linux containers for the local PostgreSQL database

### Backend Setup

Start only PostgreSQL from the repository root (the frontend and backend can run locally):

```bash
docker compose up -d --wait db
```

Add this local development connection to `backend/.env`:

```dotenv
DATABASE_URL=postgresql://meal_maker:meal_maker_dev@127.0.0.1:5433/meal_maker
```

PostgreSQL is available only on localhost port 5433, so it can coexist with a native PostgreSQL installation on port 5432. These credentials are for local development only. This creates a fresh database; existing native PostgreSQL or SQLite data is not copied.

```bash
cd backend
uv sync
uv run alembic upgrade head
```

Set `SECRET_KEY` in `backend/.env` or the backend process environment before starting the app. Generate a random value with:

```bash
uv run python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Keep this value private and stable across backend instances. The backend refuses to start without it. Configure it in your deployment environment too; changing it invalidates existing tokens.

```bash
uv run uvicorn app.main:app --reload
```

### Frontend Setup

```bash
cd frontend
pnpm install
pnpm dev
```

### Docker Setup

To run all services in Docker instead, initialize the database before starting the app:

```bash
docker compose up -d --wait db
docker compose run --build --rm backend uv run alembic upgrade head
docker compose --env-file ./frontend/.env up --build
```

Set `NEXT_PUBLIC_API_URL` in `frontend/.env` to the API URL reachable from the user's browser. The Compose command above passes it into the Next.js build and defaults to `http://localhost:8000` when unset. Rebuild the frontend image after changing the URL.

The containerized backend connects to `db:5432`; the locally running backend uses `127.0.0.1:5433`. Database data persists in the `meal_maker_postgres_data` Docker volume. Stop only the database with `docker compose stop db` and start it again with `docker compose up -d --wait db`. `docker compose down` also preserves the data; adding `-v` deletes it.

### Database Migrations

```bash
cd backend
uv run alembic revision -m "describe change"
uv run alembic upgrade head
```

For production deploys, run `alembic upgrade head` against the live Postgres database before the app starts serving traffic. The app keeps SQLite as the default local fallback, but production should use the configured Postgres `DATABASE_URL`.

The account identity migration requires unique usernames after lowercasing. Check for existing collisions with `SELECT lower(username), count(*) FROM users GROUP BY lower(username) HAVING count(*) > 1;` and resolve them before upgrading. The migration preserves username spelling and existing account data. Users must sign in again after deployment because tokens issued before this change are no longer accepted.

For an existing SQLite database, back it up and migrate it before starting the updated app. If it was created through the SQLite fallback and has no Alembic history, verify that its schema matches revision `7bd3a31eecbf` before stamping that revision and upgrading. A fresh SQLite database can still be created by starting the app.

## Testing and Verification

The dependency audit runs on pull requests, pushes to `master` and `prod`, and weekly. To run it locally:

```bash
cd backend
uv audit --locked --preview-features audit-command
```

Use the following checks before considering MVP work complete:

### Backend tests

```bash
cd backend
pytest
```

You can also run the backend tests from the repository root:

```bash
python -m pytest backend
```

### Frontend validation

Run the frontend workflow test suite:

```bash
cd frontend
pnpm test
```

The tests use Vitest and React Testing Library with mocked API services. They cover guest ingredient matching, recipe filters, recipe details and missing ingredients, and shopping-list management.

Then run a production build:

```bash
cd frontend
pnpm build
```

Run the browser end-to-end suite against isolated local frontend, backend, and SQLite instances:

```bash
cd frontend
pnpm exec playwright install chromium
pnpm test:e2e
```

The E2E suite creates `backend/e2e_test.db`; the file is ignored by Git and recreated for each run.

Optional lint step:

```bash
cd frontend
pnpm lint
```

### Manual MVP check

After the services are running, verify that you can:

1. Add or manage ingredients
2. View recipe suggestions based on available ingredients
3. Filter recipes by meal type and diet
4. Open a recipe detail page
5. Add missing ingredients to the shopping list

## MVP Completion Checklist

Use this checklist to finish and verify the MVP:

1. Verify ingredient-based recipe suggestion endpoints and frontend queries work correctly.
2. Confirm the database is seeded with initial recipe and ingredient data, including running the seed script when needed.
3. Validate meal type, dietary, and ingredient filters end to end.
4. Ensure the recipe detail page returns and displays ingredients, instructions, cooking time, and servings.
5. Confirm shopping list create, update, and delete flows work from the UI through the API.
6. Keep backend and frontend API contracts in sync as endpoints evolve.
7. Verify imported recipes appear in the local library.
8. Test the application end to end and prepare deployment once MVP behavior is stable.

This README is now the single maintained source of truth for project scope, setup, validation, and near-term priorities.

## How imported ingredients match

Provider adapters build an `ImportedRecipe` with one `IngredientLine` per source line.
Keep the original wording and pass quantities, units and preparation separately when available.
Use `free_text_line` for unstructured lines. The importer keeps recipe IDs scoped to
each provider while sharing ingredient lookup keys across recipes and fridges.

The backend reads `backend/util/ingredients-with-possible-units.csv` on demand.
It checks count units against the food and uses a unique Spoonacular name when
only an ID is supplied. IDs with several distinct catalog names are resolved by
name because even gluten-free and regular breads can share an ID. Unknown foods
can still be imported. Possible units do not establish conversion ratios.

Add reviewed English synonyms to `backend/util/ingredient_aliases.csv` as a
canonical name followed by a semicolon and comma-separated aliases. Use singular
forms where possible. An empty alias field preserves a grocery term such as
`oats` during singularization. Restart the backend after edits. Changes to
lookup keys apply to fresh imports and do not rewrite existing data.

## Import recipes from TheMealDB

From `backend/`, after applying the database migrations, search by meal name and import the results into the configured database:

```powershell
uv run python -m util.themealdb "Arrabiata"
```

Running the command again refreshes the same TheMealDB records. Spoonacular recipes stay separate, and both sources share the ingredient catalog. Each recipe commits independently, so a failed batch can be rerun. The shared key `1` is for development and education. Set `THEMEALDB_API_KEY` to use your own key. See [TheMealDB access and bulk limits](https://www.themealdb.com/api.php).

## Notes

- Backend tests live under the backend tests folder.
- Frontend auth and API behavior are centralized in the frontend services and context layers.
- For local development, review environment configuration before deployment-related changes.
