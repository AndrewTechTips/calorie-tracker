import { mountIsland } from "../react/island";
import { AddSheet } from "./AddSheet";
import { BottomNav } from "./BottomNav";
import { Header } from "./Header";

export function mountShell(): void {
  for (const [id, Component] of [
    ["header-root", Header],
    ["nav-root", BottomNav],
    ["add-sheet-root", AddSheet],
  ] as const) {
    const host = document.getElementById(id);
    if (host) mountIsland(host, Component, {});
  }
}
