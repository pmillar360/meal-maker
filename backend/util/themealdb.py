"""Import TheMealDB name-search results into the configured Meal Maker library."""
import argparse
import os
import re

import requests

from app.database import SessionLocal
from crud.recipe_import import ImportedRecipe, IngredientLine, save_import
from util.recipe_normalization import LEADING_MEASURE, instruction_sections


def themealdb_recipe(meal) -> ImportedRecipe:
    lines = []
    for index in range(1, 21):
        name = (meal.get(f"strIngredient{index}") or "").strip()
        if not name:
            continue
        measure = (meal.get(f"strMeasure{index}") or "").strip()
        spaced_measure = re.sub(r"(?<=\d)(?=(?:mg|kg|g|ml|l|oz|lbs?)$)", " ", measure, flags=re.I)
        match = LEADING_MEASURE.fullmatch(spaced_measure)
        quantity, unit = match.groups() if match else (measure or None, None)
        lines.append(IngredientLine(name=name, original=" ".join(filter(None, (measure, name))),
                                    quantity=quantity, unit=unit))

    return ImportedRecipe.model_validate({
        "provider": "themealdb",
        "external_id": meal["idMeal"],
        "title": meal["strMeal"],
        "image_url": meal.get("strMealThumb"),
        "source_url": meal.get("strSource") or f"https://www.themealdb.com/meal/{meal['idMeal']}",
        "sections": instruction_sections(meal.get("strInstructions")),
        "lines": lines,
    })


def import_search(db, query):
    api_key = os.getenv("THEMEALDB_API_KEY") or "1"
    response = requests.get(f"https://www.themealdb.com/api/json/v1/{api_key}/search.php",
                            params={"s": query}, timeout=20)
    response.raise_for_status()
    meals = response.json()["meals"] or []
    return [save_import(db, themealdb_recipe(meal)).id for meal in meals]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query", help="Meal name to search for")
    args = parser.parse_args()
    with SessionLocal() as db:
        ids = import_search(db, args.query)
    print(f"Imported or refreshed {len(ids)} recipes.")


if __name__ == "__main__":
    main()
