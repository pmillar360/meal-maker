import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import Link from 'next/link';
import { FridgeItem, Ingredient, Recipe, RecipeAvailabilitySummary } from '../services/TypeService';
import {
  getFeaturedRecipes,
  getRecipeById,
  getRecipesByIngredients,
  getRecipesWithFridgeAvailability,
  getUserFavouriteRecipes,
} from '../services/recipeService';
import { getAllIngredients } from '../services/ingredientService';
import { rankRecipeAvailability, RecipeRankingMode, uniqueRecipes } from '../services/recipeRankingService';
import RecipeCard from '../components/RecipeCard';
import { useAuth } from '../context/AuthContext';
import { addFridgeIngredient, deleteFridgeIngredient, getFridgeIngredients } from '../services/fridgeService';
import IngredientMultiSelect from '../components/IngredientMultiSelect';

import { FridgeSelection, GUEST_FRIDGE_STORAGE_KEY, matchesSelection, readGuestFridge, resolveGuestSelections } from '../services/guestFridge';

const HOME_RANKING_MODE: RecipeRankingMode = 'balanced';


function rankFridgeMatches(summaries: RecipeAvailabilitySummary[]) {
  return rankRecipeAvailability(
    summaries.filter(summary => summary.available_ingredients > 0),
    HOME_RANKING_MODE
  );
}

export default function Home() {
  const { isLoggedIn, isLoading: authLoading } = useAuth();
  return <HomeContent key={isLoggedIn ? 'account' : 'guest'} isLoggedIn={isLoggedIn} authLoading={authLoading} />;
}

function HomeContent({ isLoggedIn, authLoading }: { isLoggedIn: boolean; authLoading: boolean }) {
  const [featuredRecipes, setFeaturedRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [fridgeItems, setFridgeItems] = useState<FridgeItem[]>([]);
  const [localFridgeItems, setLocalFridgeItems] = useState<FridgeSelection[]>([]);
  const [localFridgeLoaded, setLocalFridgeLoaded] = useState(false);
  const [matchedRecipes, setMatchedRecipes] = useState<Recipe[]>([]);
  const [availabilityByRecipeId, setAvailabilityByRecipeId] = useState<Record<number, RecipeAvailabilitySummary>>({});
  const [favouriteRecipeIds, setFavouriteRecipeIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [matchingLoading, setMatchingLoading] = useState(isLoggedIn);
  const canShowMatches = isLoggedIn || localFridgeItems.length > 0;

  const selectedFridgeIngredients = useMemo(() => {
    const items = isLoggedIn
      ? fridgeItems.map(item => ({ id: item.ingredient_id ?? undefined, name: item.name }))
      : localFridgeItems;
    return items.map((item, index) => ({
      name: item.name,
      id: item.id ?? ingredients.find(ingredient => matchesSelection(item, ingredient))?.id ?? -(index + 1),
    }));
  }, [isLoggedIn, fridgeItems, localFridgeItems, ingredients]);

  const loadLoggedInMatches = () =>
    Promise.all([getFridgeIngredients(), getRecipesWithFridgeAvailability()]).then(([fridgeData, availabilityData]) => {
      setFridgeItems(fridgeData);

      const sortedAvailability = rankFridgeMatches(availabilityData);

      const topMatches = uniqueRecipes(sortedAvailability.map(item => item.recipe)).slice(0, 9);
      const nextAvailabilityMap: Record<number, RecipeAvailabilitySummary> = {};
      sortedAvailability.forEach((item) => {
        nextAvailabilityMap[item.recipe.id] = item;
      });

      setMatchedRecipes(topMatches);
      setAvailabilityByRecipeId(nextAvailabilityMap);
    }).catch(error => {
      console.error('Failed to load fridge-based recipe matches:', error);
    }).finally(() => setMatchingLoading(false));

  useEffect(() => {
    const loadFeaturedRecipes = async () => {
      let catalog: Ingredient[] = [];
      try {
        const [recipes, allIngredients] = await Promise.all([
          getFeaturedRecipes(9),
          getAllIngredients(),
        ]);
        setFeaturedRecipes(uniqueRecipes(recipes));
        catalog = allIngredients;
        setIngredients(allIngredients);
      } catch (error) {
        if (axios.isAxiosError(error) && !error.response) {
          // Network error — server is asleep, overlay handles it, keep loading state
          return;
        }
        console.error("Failed to load featured recipes:", error);
      }
      if (!isLoggedIn) {
        try {
          setLocalFridgeItems(resolveGuestSelections(readGuestFridge(), catalog));
        } catch (error) {
          console.error('Failed to read guest fridge ingredients:', error);
        }
        setLocalFridgeLoaded(true);
      }
      setLoading(false);
    };
    loadFeaturedRecipes();
  }, [isLoggedIn]);

  useEffect(() => {
    if (isLoggedIn) loadLoggedInMatches();
  }, [isLoggedIn]);

  useEffect(() => {
    if (authLoading || isLoggedIn || localFridgeItems.length === 0) return;

    let cancelled = false;
    const loadLocalMatches = async () => {
      setMatchingLoading(true);
      try {
        const recipes = await getRecipesByIngredients(
          localFridgeItems.filter(item => item.id === undefined).map(item => item.name),
          9,
          localFridgeItems.flatMap(item => item.id === undefined ? [] : [item.id])
        );
        const recipeDetails = await Promise.all(
          uniqueRecipes(recipes).map((recipe) => getRecipeById(recipe.id).catch(() => null))
        );
        if (cancelled) return;

        const validDetails = recipeDetails.filter((recipe): recipe is Recipe => Boolean(recipe));

        const nextAvailabilityMap: Record<number, RecipeAvailabilitySummary> = {};

        validDetails.forEach((recipe) => {
          const ingredients = new Map(recipe.recipe_ingredients?.map(({ ingredient }) => [ingredient.id, ingredient]));
          const missingNames = [...ingredients.values()].filter(ingredient =>
            !localFridgeItems.some(item => matchesSelection(item, ingredient))
          ).map(ingredient => ingredient.name);
          const total = ingredients.size;
          const missing = missingNames.length;
          const available = total - missing;

          nextAvailabilityMap[recipe.id] = {
            recipe,
            total_ingredients: total,
            available_ingredients: available,
            missing_ingredients: missing,
            missing_ingredient_names: missingNames,
          };
        });

        const rankedSummaries = rankFridgeMatches(validDetails.map(recipe => nextAvailabilityMap[recipe.id]));

        const sortedRecipes = rankedSummaries.map((summary) => summary.recipe);
        const sortedAvailabilityMap: Record<number, RecipeAvailabilitySummary> = {};
        rankedSummaries.forEach((summary) => {
          sortedAvailabilityMap[summary.recipe.id] = summary;
        });

        setMatchedRecipes(sortedRecipes);
        setAvailabilityByRecipeId(sortedAvailabilityMap);
      } catch (error) {
        console.error('Failed to load local fridge matches:', error);
      } finally {
        if (!cancelled) setMatchingLoading(false);
      }
    };

    loadLocalMatches();
    return () => { cancelled = true; };
  }, [authLoading, isLoggedIn, localFridgeItems]);

  useEffect(() => {
    if (isLoggedIn) {
      const loadFavourites = async () => {
        try {
          const favourites = await getUserFavouriteRecipes();
          setFavouriteRecipeIds(favourites.map(f => f.id));
        } catch (error) {
          console.error("Failed to load favourite recipes:", error);
        }
      };
      loadFavourites();
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (isLoggedIn || !localFridgeLoaded) {
      return;
    }

    try {
      localStorage.setItem(GUEST_FRIDGE_STORAGE_KEY, JSON.stringify(localFridgeItems));
    } catch (error) {
      console.error('Failed to save guest fridge ingredients:', error);
    }
  }, [isLoggedIn, localFridgeItems, localFridgeLoaded]);

  const handleAddFridgeItems = async (items: Ingredient[]) => {
    if (items.length === 0) {
      return;
    }

    const selectedIds = new Set(selectedFridgeIngredients.map(item => item.id));
    const itemsToAdd = items.filter(item => !selectedIds.has(item.id));

    if (itemsToAdd.length === 0) {
      return;
    }

    if (isLoggedIn) {
      try {
        await Promise.all(
          itemsToAdd.map(({ id, name }) => addFridgeIngredient({ ingredient_id: id, name, quantity: '' }))
        );
        setMatchingLoading(true);
        await loadLoggedInMatches();
      } catch (error) {
        console.error('Failed to add fridge ingredient:', error);
      }
      return;
    }

    setLocalFridgeItems((prev) => {
      const nextItems = itemsToAdd.filter(ingredient => !prev.some(item => matchesSelection(item, ingredient)));
      return [...prev, ...nextItems];
    });
  };

  const handleRemoveFridgeItem = async (value: number | string) => {
    if (isLoggedIn && typeof value === 'number') {
      try {
        await deleteFridgeIngredient(value);
        setMatchingLoading(true);
        await loadLoggedInMatches();
      } catch (error) {
        console.error('Failed to remove fridge ingredient:', error);
      }
      return;
    }

    if (!isLoggedIn) {
      setLocalFridgeItems(prev => prev.filter(item => (item.id ?? item.name) !== value));
    }
  };

  return (
    <div className="space-y-10">
      {/* Hero Section */}
      <section className="rounded-xl bg-linear-to-r from-primary-light to-primary p-8 text-white">
        <div className="max-w-3xl mx-auto text-center space-y-6">
          <h1 className="text-4xl font-bold">Welcome to Meal Maker</h1>
          <p className="text-xl">Add your fridge ingredients and instantly find what you can cook</p>
          <div className="mx-auto w-full max-w-3xl rounded-2xl border border-white/60 bg-white/95 p-5 text-left shadow-lg backdrop-blur-sm">
            <label htmlFor="fridge-ingredients" className="mb-2 block text-base font-semibold text-primary-dark">
              Start here: search and add ingredients from your fridge
            </label>
            <IngredientMultiSelect
              options={ingredients}
              selectedIngredients={selectedFridgeIngredients}
              onChange={handleAddFridgeItems}
              placeholder="Try eggs, spinach, onion..."
              containerClassName="max-w-none"
              inputClassName="text-base py-3"
            />
            <p className="mt-2 text-xs text-gray-600">
              Select ingredients one by one. Each selection is added immediately to your fridge list below.
            </p>
          </div>
          <div className="flex justify-center space-x-4">
            <Link href="/recipes" className="btn bg-white text-primary hover:bg-gray-100">
              Browse Recipes
            </Link>
            <Link href="/shopping-list" className="btn bg-primary-dark text-white hover:bg-opacity-90">
              My Shopping List
            </Link>
          </div>
        </div>
      </section>

      <section className="py-2">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl font-bold">What Can I Cook Right Now?</h2>
          <Link href="/recipes?applyFridge=1" className="text-primary hover:text-primary-dark">
            Explore all recipes →
          </Link>
        </div>

        <div className="card p-5 space-y-4">

          {!isLoggedIn && (
            <p className="text-sm text-gray-500">
              You are using temporary local fridge matching. Log in to save your fridge and sync availability across pages.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {isLoggedIn
              ? fridgeItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleRemoveFridgeItem(item.id)}
                    className="rounded-full bg-blue-100 px-3 py-1 text-sm text-blue-800 hover:bg-blue-200"
                  >
                    {item.name} ×
                  </button>
                ))
              : localFridgeItems.map((item) => (
                  <button
                    key={item.id ?? item.name}
                    onClick={() => handleRemoveFridgeItem(item.id ?? item.name)}
                    className="rounded-full bg-blue-100 px-3 py-1 text-sm text-blue-800 hover:bg-blue-200"
                  >
                    {item.name} ×
                  </button>
                ))}
            {selectedFridgeIngredients.length === 0 && (
              <p className="text-sm text-gray-500">Add ingredients to start getting recipe matches.</p>
            )}
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {canShowMatches && matchingLoading ? (
              <p>Finding your best recipe matches...</p>
            ) : canShowMatches && matchedRecipes.length > 0 ? (
              matchedRecipes.map((recipe) => (
                <RecipeCard
                  key={recipe.id}
                  recipe={recipe}
                  favouriteRecipeIds={favouriteRecipeIds}
                  availability={availabilityByRecipeId[recipe.id]}
                />
              ))
            ) : (
              <p className="text-gray-500">No recipe matches yet.</p>
            )}
          </div>
        </div>
      </section>

      {/* Features Section */}
      {/* <section className="py-8">
        <h2 className="text-2xl font-bold text-center mb-8">How It Works</h2>
        <div className="grid md:grid-cols-3 gap-8">
          <div className="card p-6 text-center">
            <div className="text-primary text-4xl mb-4">1</div>
            <h3 className="text-xl font-semibold mb-2">Add Your Fridge</h3>
            <p className="text-gray-600">List what you already have at home</p>
          </div>
          <div className="card p-6 text-center">
            <div className="text-primary text-4xl mb-4">2</div>
            <h3 className="text-xl font-semibold mb-2">See Recipe Availability</h3>
            <p className="text-gray-600">Quickly spot what you can make and what is missing</p>
          </div>
          <div className="card p-6 text-center">
            <div className="text-primary text-4xl mb-4">3</div>
            <h3 className="text-xl font-semibold mb-2">Create Shopping Lists</h3>
            <p className="text-gray-600">Add missing ingredients to your shopping list</p>
          </div>
        </div>
      </section> */}
      {/* Featured Recipes Section */}
      <section className="py-8">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold">Featured Recipes</h2>
          <Link href="/recipes" className="text-primary hover:text-primary-dark">
            View all →
          </Link>
        </div>
        <div className="grid md:grid-cols-3 gap-6">
          {loading ? (
            <p>Loading featured recipes...</p>
          ) : featuredRecipes.length > 0 ? (
            featuredRecipes.map(recipe => (
              <RecipeCard 
                key={recipe.id} 
                recipe={recipe} 
                favouriteRecipeIds={favouriteRecipeIds}
              />
            ))
          ) : (
            <p className="text-gray-500">No featured recipes available</p>
          )}
        </div>
      </section>
    </div>
  );
}
