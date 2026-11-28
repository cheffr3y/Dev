"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { IngredientOption } from "./RecipeIngredientEditor";

// The recipe page sends the ingredient catalog once; every row's editor reads it here
// instead of receiving its own copy (roadmap 3.9: the copies made the page ~10x larger).
const IngredientOptions = createContext<IngredientOption[]>([]);

export function IngredientOptionsProvider({ items, children }: { items: IngredientOption[]; children: ReactNode }) {
  return <IngredientOptions.Provider value={items}>{children}</IngredientOptions.Provider>;
}

export function useIngredientOptions() {
  return useContext(IngredientOptions);
}
