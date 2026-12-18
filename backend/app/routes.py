from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from crud import fridge
from crud import ingredients
from crud import recipes
from crud import shopping_list
from crud import users
from crud.users import get_current_active_user

from . import schemas
from .database import get_db

router = APIRouter()


# Root Endpoint
@router.get("/")
def read_root():
    return {"message": "Welcome to Meal Maker API"}


# Health Check Endpoint
@router.get("/health")
def health_check():
    return {"status": "ok"}

# Recipe Endpoints
@router.get("/recipes/", response_model=List[schemas.RecipeListItem])
def get_recipes(
    ingredients: Optional[str] = Query(None, description="Require all comma-separated ingredient names"),
    ingredient_ids: Optional[List[int]] = Query(None, description="Require all selected ingredient IDs"),
    meal_types: Optional[str] = Query(
        None,
        description="Comma separated list of meal types (breakfast, lunch, dinner, snack)",
    ),
    diet: Optional[str] = Query(None, description="Dietary restriction (vegetarian, vegan, etc)"),
    search: Optional[str] = Query(None, description="Recipe title search query"),
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
):
    """Get recipes with optional filtering by ingredients, meal type, and dietary restrictions"""
    ingredient_list = ingredients.split(",") if ingredients else []
    meal_type_list = meal_types.split(",") if meal_types else []
    return recipes.get_recipes(
        db, ingredient_list, meal_type_list, diet, search, skip, limit, ingredient_ids=ingredient_ids,
    )


@router.get("/recipes/with-fridge-availability/", response_model=List[schemas.RecipeAvailabilitySummary])
def get_recipes_with_fridge_availability(
    ingredients: Optional[str] = Query(None, description="Require all comma-separated ingredient names"),
    ingredient_ids: Optional[List[int]] = Query(None, description="Require all selected ingredient IDs"),
    meal_types: Optional[str] = Query(
        None,
        description="Comma separated list of meal types (breakfast, lunch, dinner, snack)",
    ),
    diet: Optional[str] = Query(None, description="Dietary restriction (vegetarian, vegan, etc)"),
    search: Optional[str] = Query(None, description="Recipe title search query"),
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    ingredient_list = ingredients.split(",") if ingredients else []
    meal_type_list = meal_types.split(",") if meal_types else []
    return recipes.get_recipes_with_fridge_availability(
        db, user.id, ingredient_list, meal_type_list, diet, search, skip, limit, ingredient_ids=ingredient_ids,
    )


@router.get("/recipes/{recipe_id}", response_model=schemas.RecipeDetail)
def get_recipe(recipe_id: int, db: Session = Depends(get_db)):
    """Get detailed information for a specific recipe"""
    return recipes.get_recipe_by_id(db, recipe_id)


@router.get("/recipes/{recipe_id}/availability/", response_model=schemas.RecipeAvailabilityDetail)
def get_recipe_availability(
    recipe_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    return recipes.get_recipe_availability_for_user(db, user.id, recipe_id)


@router.post(
    "/recipes/{recipe_id}/missing-to-shopping-list/",
    response_model=schemas.MissingIngredientsAddedResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_missing_ingredients_to_shopping_list(
    recipe_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    missing_recipe_ingredients = recipes.get_missing_recipe_ingredients_for_user(db, user.id, recipe_id)
    created_items = shopping_list.add_recipe_ingredients_to_shopping_list(db, user.id, missing_recipe_ingredients)
    return {
        "created_items": created_items,
        "created_count": len(created_items),
    }


@router.get("/recipes/featured/", response_model=List[schemas.RecipeDetail])
def get_featured_recipes(
    number: int = 9,
    db: Session = Depends(get_db),
):
    """Get a number of featured recipes"""
    if number < 1 or number > 20:
        raise HTTPException(status_code=400, detail="Number of featured recipes must be between 1 and 20")
    return recipes.get_featured_recipes(db, number)


@router.get("/recipes/suggestions/", response_model=List[schemas.Recipe])
def get_recipe_suggestions(ingredients: str = "", count: int = 5, ingredient_ids: Optional[List[int]] = Query(None), db: Session = Depends(get_db)):
    """Get recipe suggestions based on user preferences"""
    ingredient_names = [name.strip() for name in ingredients.split(",") if name.strip()]
    if not ingredient_names and not ingredient_ids:
        raise HTTPException(status_code=422, detail="Provide at least one ingredient name or ID")
    return recipes.get_recipe_suggestions_by_ingredients(db, ingredient_names, count, fetchExternal=True, ingredient_ids=ingredient_ids)


# Recipe Metadata Endpoints
@router.get("/ingredients/", response_model=List[schemas.Ingredient])
def get_all_ingredients(db: Session = Depends(get_db)):
    """Get all available ingredients"""
    return ingredients.get_all_ingredients(db)


@router.get("/diets/", response_model=List[schemas.Diet])
def get_all_diets(db: Session = Depends(get_db)):
    """Get all diets"""
    return recipes.get_all_diets(db)


@router.get("/meal-types/", response_model=List[schemas.MealType])
def get_all_meal_types(db: Session = Depends(get_db)):
    """Get all meal types"""
    return recipes.get_all_meal_types(db)


# Shopping List Endpoints
@router.post("/shopping-list/", response_model=schemas.ShoppingListItem, status_code=status.HTTP_201_CREATED)
def create_shopping_list_item(
    item: schemas.ShoppingListItemCreate,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    """Add item to shopping list"""
    return shopping_list.add_shopping_list_item(db, user.id, item)


@router.get("/shopping-list/", response_model=List[schemas.ShoppingListItem])
def read_shopping_list(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    """Get all shopping list items"""
    return shopping_list.get_shopping_list(db, user.id, skip, limit)


@router.patch("/shopping-list/{item_id}", response_model=schemas.ShoppingListItem)
def update_shopping_list_item(
    item_id: int,
    item: schemas.ShoppingListItemUpdate,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    """Update shopping list item"""
    db_item = shopping_list.update_shopping_list_item(db, user.id, item_id, item)
    if db_item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return db_item


@router.delete("/shopping-list/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shopping_list_item(
    item_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_active_user),
):
    """Delete shopping list item"""
    result = shopping_list.delete_shopping_list_item(db, user.id, item_id)
    if not result:
        raise HTTPException(status_code=404, detail="Item not found")
    return None


# Auth Helper Functions
def _clear_auth_cookies(response: Response):
    response.delete_cookie("access_token")
    response.delete_cookie("refresh_token")


# Auth and User Endpoints
@router.post("/auth/tokens", response_model=schemas.TokenResponse)
def create_auth_token(
    form_data: schemas.LoginRequest,
    db: Session = Depends(get_db),
):
    """Create access and refresh tokens for an existing user."""
    return users.login(form_data, db)


@router.get("/users/me", response_model=schemas.UserIdentity)
def read_current_user(user: schemas.User = Depends(get_current_active_user)):
    """Get the authenticated user's identity."""
    return {"username": user.username}


@router.post("/users", response_model=schemas.TokenResponse, status_code=status.HTTP_201_CREATED)
def create_user(user_data: schemas.UserCreate, db: Session = Depends(get_db)):
    """Create a user account and issue initial auth tokens."""
    return users.register_user(user_data, db)


@router.post("/auth/tokens/refresh", response_model=schemas.TokenResponse)
def refresh_auth_token(request: Request, db: Session = Depends(get_db)):
    """Issue a new access token and rotate the refresh token cookie."""
    refresh_token = request.cookies.get("refresh_token")
    if not refresh_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token missing")
    return users.refresh_token(refresh_token, db)


@router.delete("/auth/tokens/current", status_code=status.HTTP_204_NO_CONTENT)
def delete_current_auth_token(request: Request, response: Response, db: Session = Depends(get_db)):
    """Revoke the current refresh token and clear auth cookies."""
    refresh_token = request.cookies.get("refresh_token")
    if refresh_token:
        users.revoke_refresh_token(refresh_token, db)
    _clear_auth_cookies(response)
    return None


# Fridge Endpoints
@router.post("/fridge/", response_model=schemas.FridgeItem, status_code=status.HTTP_201_CREATED)
def add_fridge_item(
    item: schemas.FridgeItemCreate,
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Add item to fridge"""
    return fridge.add_fridge_item(db, user.id, item)


@router.get("/fridge/", response_model=List[schemas.FridgeItem])
def get_fridge_items(
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Get all of a user's fridge items"""
    return fridge.get_fridge_items(db, user.id)


@router.patch("/fridge/{item_id}", response_model=schemas.FridgeItem)
def update_fridge_item(
    item_id: int,
    item: schemas.FridgeItemUpdate,
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Update fridge item"""
    db_item = fridge.update_fridge_item(db, user.id, item_id, item)
    if db_item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return db_item


@router.delete("/fridge/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_fridge_item(
    item_id: int,
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Delete fridge item"""
    result = fridge.delete_fridge_item(db, user.id, item_id)
    if not result:
        raise HTTPException(status_code=404, detail="Item not found")
    return None


# Favourite Recipe Endpoints
@router.put("/users/me/favourites/{recipe_id}", response_model=schemas.FavouriteRecipe)
def put_user_favourite_recipe(
    recipe_id: int,
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Idempotently add a recipe to the authenticated user's favourites."""
    return recipes.add_user_favourite_recipe(db, user.id, recipe_id)


@router.get("/users/me/favourites/", response_model=List[schemas.Recipe])
def get_current_user_favourite_recipes(
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Get the authenticated user's favourite recipes."""
    return recipes.get_user_favourite_recipes(db, user.id)


@router.delete("/users/me/favourites/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user_favourite_recipe(
    recipe_id: int,
    db: Session = Depends(get_db),
    user: schemas.User = Depends(get_current_active_user),
):
    """Remove a recipe from the authenticated user's favourites."""
    result = recipes.remove_user_favourite_recipe(db, user.id, recipe_id)
    if not result:
        raise HTTPException(status_code=404, detail="Recipe not found in favourites")
    return None
