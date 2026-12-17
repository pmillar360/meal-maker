import RecipeImage from './RecipeImage';
import Link from 'next/link';
import { FiClock, FiUsers } from 'react-icons/fi';
import { Recipe, RecipeAvailabilitySummary } from '../services/TypeService';
import React, { useState } from 'react';
import { FaHeart } from 'react-icons/fa';
import { addUserFavouriteRecipe, removeUserFavouriteRecipe } from '../services/recipeService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { toastCopy } from '../services/toastCopy';

interface RecipeCardProps {
  recipe: Recipe;
  favouriteRecipeIds?: number[];
  availability?: Pick<RecipeAvailabilitySummary, 'total_ingredients' | 'available_ingredients' | 'missing_ingredients'>;
}

export default function RecipeCard({ recipe, favouriteRecipeIds = [], availability }: RecipeCardProps) {
  const initiallyFavourite = Boolean(recipe.isFavourite || favouriteRecipeIds.includes(recipe.id));
  return <CardContent key={`${recipe.id}-${initiallyFavourite}`} recipe={recipe} availability={availability} initiallyFavourite={initiallyFavourite} />;
}

function CardContent({ recipe, availability, initiallyFavourite }: RecipeCardProps & { initiallyFavourite: boolean }) {
  const { isLoggedIn } = useAuth();
  const { addToast } = useToast();
  const [isFavourite, setIsFavourite] = useState(initiallyFavourite);
  const [isLoading, setIsLoading] = useState(false);

  const handleFavouriteClick = async (
    e: React.MouseEvent<HTMLButtonElement>,
    recipe: Recipe
  ) => {
    e.preventDefault();
    setIsLoading(true);
    
    try {
      let result: boolean;
      
      if (isFavourite) {
        result = await removeUserFavouriteRecipe(recipe.id);
      } else {
        result = await addUserFavouriteRecipe(recipe.id);
        addToast(toastCopy.favourites.added, 'success');
      }
      
      if (result) {
        setIsFavourite(!isFavourite);
      }
    } catch (error) {
      console.error('Failed to update favourite status:', error);
      addToast(toastCopy.favourites.updateFailed, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Link href={`/recipes/${recipe.id}`}>
      <div className="card hover:shadow-lg transition-shadow duration-300 cursor-pointer">
        <div className="relative h-40 bg-gray-200">
          <RecipeImage src={recipe.image_url} title={recipe.title} />
        </div>
        <div className="p-4">
          <div className='flex justify-between'>
            <h3 className="text-lg font-medium text-gray-900 mb-2">{recipe.title}</h3>
            {isLoggedIn && (
              <button
                className="bg-white bg-opacity-75 rounded-full hover:bg-opacity-100 align-top disabled:opacity-50"
                onClick={(e) => handleFavouriteClick(e, recipe)}
                disabled={isLoading}
              >
              <FaHeart
                title={isFavourite ? "Remove Recipe from Favourites" : "Add Recipe to Favourites"}
                className={` ${isFavourite ? "text-red-500" : "text-gray-200"}`}
              />
            </button>
          )}
        </div>
        {(recipe.cooking_time || recipe.servings) && (
          <div className="flex items-center text-sm text-gray-500 mb-2">
            {recipe.cooking_time && (
              <>
                <FiClock className="mr-1" />
                <span>{recipe.cooking_time} minutes</span>
              </>
            )}
            {recipe.cooking_time && recipe.servings && (
              <span className="mx-2">•</span>
            )}
            {recipe.servings && (
              <>
                <FiUsers className="mr-1" />
                <span>{recipe.servings} servings</span>
              </>
            )}
          </div>
        )}
        {availability && (
          <div className="mb-3">
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                availability.missing_ingredients === 0
                  ? 'bg-green-100 text-green-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {availability.available_ingredients}/{availability.total_ingredients} ingredients available
            </span>
          </div>
        )}
        <div className="mt-3">
          {recipe.meal_types && recipe.meal_types?.map(mealType => (
            <span
              key={mealType.id}
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 mr-2"
            >
              {mealType.name}
            </span>
          ))}
          {recipe.diets && recipe.diets.map(diet => (
            <span
              key={diet.id}
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 mr-2"
            >
              {diet.name}
            </span>
          ))}
        </div>
        {/* <div className="mt-4">
          <Link
            href={`/recipes/${recipe.id}`}
            className="text-primary hover:text-primary-dark font-medium"
          >
            View Recipe
          </Link>
        </div> */}
      </div>
    </div>    </Link>  );
}
