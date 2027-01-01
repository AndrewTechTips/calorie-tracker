// The app's mark: Ollie's face, with his headband, on a 512 x 512 ground. One
// drawing for the app, the PDF report and the icons (design/logo/make.mjs draws
// them from here: run it after a change). Paths use only M, L, C, Q and Z, and
// colours have no transparency, because report/pdf.ts draws them by hand.
export type LogoShape = { fill: string } & ({ path: string } | { x: number; y: number; rx: number; ry: number });

/** The ground, top and bottom. */
export const LOGO_GROUND = ["#ff5f3d", "#ff8a55"] as const;

export const LOGO_SHAPES: readonly LogoShape[] = [
  { path: "M75.6 220.1C51.4 158.7 51.4 110.3 68.1 71.3C105.3 108.5 153.7 128.9 209.5 136.4Z", fill: "#7d6558" },
  { path: "M436.4 220.1C460.6 158.7 460.6 110.3 443.9 71.3C406.7 108.5 358.3 128.9 302.5 136.4Z", fill: "#7d6558" },
  { path: "M256 123.4C378.8 123.4 458.7 201.5 458.7 316.8C458.7 402.4 469.9 467.5 494.1 540L17.9 540C42.1 467.5 53.3 402.4 53.3 316.8C53.3 201.5 133.2 123.4 256 123.4Z", fill: "#e6c8ab" },
  { path: "M82.1 207.1Q256 99.2 429.9 207.1Q446.6 235 456 270.3Q256 140.1 56 270.3Q65.3 235 82.1 207.1Z", fill: "#ffc933" },
  { path: "M72.8 222.9Q256 110.3 439.2 222.9L449.4 247.1Q256 127.1 62.6 247.1Z", fill: "#ff5f3d" },
  { x: 170.4, y: 326.1, rx: 95.5, ry: 95.5, fill: "#22130b" },
  { x: 341.6, y: 326.1, rx: 95.5, ry: 95.5, fill: "#22130b" },
  { x: 170.4, y: 326.1, rx: 84, ry: 84, fill: "#fffdf8" },
  { x: 341.6, y: 326.1, rx: 84, ry: 84, fill: "#fffdf8" },
  { x: 185.3, y: 331.7, rx: 53.9, ry: 53.9, fill: "#22130b" },
  { x: 203.9, y: 309.4, rx: 19.5, ry: 19.5, fill: "#ffffff" },
  { x: 166.7, y: 355.9, rx: 8.4, ry: 8.4, fill: "#ffffff" },
  { x: 326.7, y: 331.7, rx: 53.9, ry: 53.9, fill: "#22130b" },
  { x: 345.3, y: 309.4, rx: 19.5, ry: 19.5, fill: "#ffffff" },
  { x: 308.1, y: 355.9, rx: 8.4, ry: 8.4, fill: "#ffffff" },
  { path: "M256 370.7C282 370.7 300.6 381.9 302.5 396.8C296.9 432.1 274.6 452.6 256 463.7C237.4 452.6 215.1 432.1 209.5 396.8C211.4 381.9 230 370.7 256 370.7Z", fill: "#ffc933" },
  { path: "M209.5 396.8C237.4 409.8 274.6 409.8 302.5 396.8C296.9 432.1 274.6 452.6 256 463.7C237.4 452.6 215.1 432.1 209.5 396.8Z", fill: "#f0a21c" },
  { x: 94.2, y: 437.7, rx: 27.9, ry: 17.7, fill: "#f4a386" },
  { x: 417.8, y: 437.7, rx: 27.9, ry: 17.7, fill: "#f4a386" },
];
