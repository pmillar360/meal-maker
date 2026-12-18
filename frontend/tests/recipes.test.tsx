import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Recipes from '../pages/recipes';
import { resolveGuestSelections } from '../services/guestFridge';
import { tomato, tomatoPasta } from './fixtures';

const mocks = vi.hoisted(() => ({
  query: {} as { applyFridge?: string },
  getRecipes: vi.fn(),
  getRecipesWithFridgeAvailability: vi.fn(),
  getAllMealTypes: vi.fn(),
  getAllDiets: vi.fn(),
  getAllIngredients: vi.fn(),
  getFridgeIngredients: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('next/router', () => ({
  useRouter: () => ({ isReady: true, query: mocks.query }),
}));
vi.mock('../services/recipeService', () => ({
  getRecipes: mocks.getRecipes,
  getRecipesWithFridgeAvailability: mocks.getRecipesWithFridgeAvailability,
  getAllMealTypes: mocks.getAllMealTypes,
  getAllDiets: mocks.getAllDiets,
}));
vi.mock('../services/ingredientService', () => ({ getAllIngredients: mocks.getAllIngredients }));
vi.mock('../services/fridgeService', () => ({ getFridgeIngredients: mocks.getFridgeIngredients }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isLoggedIn: false }),
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ addToast: mocks.addToast }),
}));

describe('recipe discovery workflow', () => {
  beforeEach(() => {
    mocks.query = {};
    mocks.getAllIngredients.mockResolvedValue([tomato]);
    mocks.getAllMealTypes.mockResolvedValue([{ id: 1, name: 'Dinner' }]);
    mocks.getAllDiets.mockResolvedValue([{ id: 1, name: 'vegetarian' }]);
    mocks.getRecipes.mockResolvedValue([tomatoPasta]);
  });

  it('lets the user clear the fridge filter enabled by the URL', async () => {
    mocks.query = { applyFridge: '1' };
    localStorage.setItem('meal-maker-local-fridge-items', JSON.stringify(['Onion']));
    const user = userEvent.setup();
    render(<Recipes />);
    await screen.findByText('No recipes found.');
    const checkbox = screen.getByRole('checkbox', { name: 'Apply fridge ingredients' });
    expect(checkbox).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(checkbox).not.toBeChecked();
    expect(await screen.findByRole('heading', { name: 'Tomato Pasta' })).toBeInTheDocument();
  });

  it('keeps the selected diet results when an older unfiltered request finishes last', async () => {
    let finishInitial!: () => void;
    mocks.getRecipes.mockReturnValueOnce(new Promise(resolve => {
      finishInitial = () => resolve([{ ...tomatoPasta, id: 99, title: 'Chicken Soup' }]);
    }));
    const user = userEvent.setup();
    render(<Recipes />);
    await screen.findByRole('option', { name: 'Vegetarian' });
    await user.selectOptions(screen.getByLabelText('Diet Type:'), 'vegetarian');
    await screen.findByRole('heading', { name: 'Tomato Pasta' });
    await act(async () => finishInitial());
    expect(screen.getByRole('heading', { name: 'Tomato Pasta' })).toBeInTheDocument();
    expect(screen.queryByText('Chicken Soup')).not.toBeInTheDocument();
  });

  it('fetches recipes once on load and does not refetch when applying local fridge ingredients', async () => {
    localStorage.setItem('meal-maker-local-fridge-items', JSON.stringify(['Onion']));
    const user = userEvent.setup();
    render(<Recipes />);

    expect(await screen.findByRole('heading', { name: 'Tomato Pasta' })).toBeInTheDocument();
    await waitFor(() => expect(mocks.getRecipes).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('checkbox', { name: 'Apply fridge ingredients' }));
    expect(screen.getByText('No recipes found.')).toBeInTheDocument();
    expect(mocks.getRecipes).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('checkbox', { name: 'Apply fridge ingredients' }));
    expect(screen.getByRole('heading', { name: 'Tomato Pasta' })).toBeInTheDocument();
    expect(mocks.getRecipes).toHaveBeenCalledTimes(1);
  });

  it('recovers a merged guest ID by alias without overriding valid IDs', async () => {
    const onion = { id: 20, name: 'Green onion', aliases: ['spring onion'] };
    const stale = { id: 99, name: 'Spring onion' };
    expect(resolveGuestSelections([{ ...stale, id: tomato.id }], [onion, tomato]))
      .toEqual([{ id: tomato.id, name: tomato.name }]);
    localStorage.setItem('meal-maker-local-fridge-items', JSON.stringify([stale]));
    mocks.getAllIngredients.mockResolvedValue([onion]);
    mocks.getRecipes.mockResolvedValue([{ ...tomatoPasta, title: 'Soup', recipe_ingredients: [
      { ingredient: onion },
    ] }]);
    const user = userEvent.setup();
    render(<Recipes />);
    await screen.findByRole('heading', { name: 'Soup' });
    await user.click(screen.getByRole('checkbox', { name: 'Apply fridge ingredients' }));
    expect(screen.getByRole('heading', { name: 'Soup' })).toBeInTheDocument();
  });

  it('matches a saved guest fridge name against recipe ingredient aliases', async () => {
    localStorage.setItem('meal-maker-local-fridge-items', JSON.stringify(['onion']));
    mocks.getRecipes.mockResolvedValue([{ ...tomatoPasta, title: 'Hot Sliced Beef', recipe_ingredients: [
      { ingredient: { id: 20, name: 'Onions', aliases: ['onion', 'onions'] } },
    ] }]);
    const user = userEvent.setup();
    render(<Recipes />);
    await screen.findByRole('heading', { name: 'Hot Sliced Beef' });
    await user.click(screen.getByRole('checkbox', { name: 'Apply fridge ingredients' }));
    expect(screen.getByRole('heading', { name: 'Hot Sliced Beef' })).toBeInTheDocument();
  });

  it('loads recipes and applies meal type and diet filters', async () => {
    mocks.getRecipes.mockResolvedValue([tomatoPasta, tomatoPasta]);
    const user = userEvent.setup();
    render(<Recipes />);

    expect(await screen.findByRole('heading', { name: 'Tomato Pasta' })).toBeInTheDocument();

    const autocompleteInputs = screen.getAllByPlaceholderText('Type to search...');
    await user.type(autocompleteInputs[1], 'Dinner');
    await user.click(screen.getByText('Dinner', { selector: 'li' }));
    await user.selectOptions(screen.getByLabelText('Diet Type:'), 'vegetarian');

    await waitFor(() => {
      expect(mocks.getRecipes).toHaveBeenLastCalledWith(expect.objectContaining({
        mealTypes: [{ id: 1, name: 'Dinner' }],
        diet: 'vegetarian',
      }));
    });
    expect(screen.getAllByText('Dinner', { selector: 'span' })).toHaveLength(2);
  });
});
