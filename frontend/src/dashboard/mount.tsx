import { mountIsland } from "../react/island";
import { Hero } from "./Hero";
import { WaterCard } from "./WaterCard";

export function mountDashboard(): void {
  const hero = document.getElementById("hero-root");
  if (hero) mountIsland(hero, Hero, {});
  const water = document.getElementById("water-root");
  if (water) mountIsland(water, WaterCard, {});
}
