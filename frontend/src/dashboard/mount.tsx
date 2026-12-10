import { mountIsland } from "../react/island";
import { WaterCard } from "./WaterCard";

export function mountDashboard(): void {
  const water = document.getElementById("water-root");
  if (water) mountIsland(water, WaterCard, {});
}
