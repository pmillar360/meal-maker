from app.models import Recipe
from crud.recipe_import import save_import, spoonacular_recipe
from util.themealdb import import_search, themealdb_recipe


def test_search_import_refreshes_recipe_and_shares_food(db_session, client, monkeypatch):
    spoon = save_import(db_session, spoonacular_recipe({
        "id": 42, "title": "Garlic soup", "extendedIngredients": [{"name": "garlic"}],
    }))
    meal = {"idMeal": "42", "strMeal": "Garlic soup", "strIngredient1": "Garlic",
            "strMeasure1": "2 cloves", "strIngredient3": "Salt", "strMeasure3": "to taste",
            "strInstructions": "Chop garlic.\r\nSimmer."}

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {"meals": [meal]}

    def get(url, params, timeout):
        assert url.endswith("/1/search.php") and params == {"s": "soup"} and timeout > 0
        return Response()

    monkeypatch.setattr("util.themealdb.requests.get", get)
    first, = import_search(db_session, "soup")
    meal["strMeal"] = "Updated garlic soup"
    refreshed, = import_search(db_session, "soup")
    assert first == refreshed != spoon.id
    recipe = db_session.get(Recipe, refreshed)
    garlic, salt = recipe.recipe_ingredients
    assert garlic.ingredient_id == spoon.recipe_ingredients[0].ingredient_id
    assert (garlic.quantity, garlic.unit, garlic.original) == ("2", "cloves", "2 cloves Garlic")
    assert salt.amount == "to taste"
    assert client.get(f"/recipes/{refreshed}").json()["title"] == "Updated garlic soup"


def test_compact_metric_measure():
    recipe = themealdb_recipe({"idMeal": "42", "strMeal": "Soup",
                               "strIngredient1": "Water", "strMeasure1": "250ml"})
    line, = recipe.lines
    assert (line.quantity, line.unit, line.original) == ("250", "ml", "250ml Water")
