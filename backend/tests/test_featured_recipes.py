from datetime import datetime, timedelta
from unittest.mock import Mock

import pytest
from requests.exceptions import Timeout

from app.models import Recipe
from crud import recipes


def test_featured_fallback_preserves_refresh_date(db_session, monkeypatch):
    old = datetime.now() - timedelta(days=40)
    recipe = Recipe(title="Soup", spoonacular_id=12, image_url="https://example.org/soup.jpg",
                    last_updated=old, is_featured=True)
    db_session.add(recipe)
    db_session.commit()
    fetch = Mock(return_value={"recipes": []})
    monkeypatch.setattr(recipes, "get_random_recipes", fetch)
    for _ in range(2):
        assert recipes.get_featured_recipes(db_session, 1) == [recipe]
        assert recipe.last_updated == old
    fetch.assert_called_once_with(1)


def test_featured_fills_only_missing_slots_and_caches_results(client, db_session, monkeypatch):
    image = "https://example.org/recipe.jpg"
    db_session.add_all([
        Recipe(title="Fresh", image_url=image, is_featured=True),
        Recipe(title="Missing", is_featured=True),
        Recipe(title="Invalid", image_url="https://", is_featured=True),
        Recipe(title="Local", image_url=image),
        Recipe(title="Another local", image_url=image),
    ])
    db_session.commit()
    fetch = Mock(return_value={"recipes": [
        *[{"id": i, "title": f"Recipe {i}", "image": image} for i in range(1, 7)],
        {"id": 1, "title": "Recipe 1", "image": image},
        {"id": 7, "title": "No photo"},
    ]})
    monkeypatch.setattr(recipes, "get_random_recipes", fetch)

    for _ in range(2):
        result = client.get("/recipes/featured/").json()
        assert len({item["id"] for item in result}) == len(result) == 9
        assert all(item["image_url"] == image and item["is_featured"] for item in result)
        assert "Fresh" in {item["title"] for item in result}
    fetch.assert_called_once_with(8)
    assert len(client.get("/recipes/featured/?number=2").json()) == 2
    assert db_session.query(Recipe).filter_by(is_featured=True).count() == 9


@pytest.mark.parametrize("response", [Timeout(), {"recipes": []}])
def test_featured_falls_back_to_public_recipes(client, db_session, monkeypatch, response):
    image = "https://example.org/recipe.jpg"
    db_session.add_all([
        Recipe(title="Expired", image_url=image, is_featured=True,
               last_updated=datetime.now() - timedelta(days=2)),
        Recipe(title="Local", image_url=image),
        Recipe(title="Private", image_url=image, user_id=42),
        Recipe(title="Invalid", image_url="file:///photo.jpg"),
    ])
    db_session.commit()
    fetch = Mock(side_effect=[response])
    monkeypatch.setattr(recipes, "get_random_recipes", fetch)
    result = client.get("/recipes/featured/?number=3").json()
    assert {item["title"] for item in result} == {"Expired", "Local"}
    fetch.assert_called_once_with(3)
