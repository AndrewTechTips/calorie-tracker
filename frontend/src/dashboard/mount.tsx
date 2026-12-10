import { mountIsland } from "../react/island";
import { Hero } from "./Hero";
import { JournalList } from "./JournalList";
import { WaterCard } from "./WaterCard";

export function mountDashboard(): void {
  const hero = document.getElementById("hero-root");
  if (hero) mountIsland(hero, Hero, {});
  const journal = document.getElementById("journal-root");
  if (journal) mountIsland(journal, JournalList, {});
  const water = document.getElementById("water-root");
  if (water) mountIsland(water, WaterCard, {});
}
