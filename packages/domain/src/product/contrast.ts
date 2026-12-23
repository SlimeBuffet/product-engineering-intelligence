import type { Ux } from "@pei/contracts";

type DesignSystem = Ux["designSystem"];

/** WCAG 2.x minimum ratios for text, large text and interface parts. */
export const MINIMUM_CONTRAST = { text: 4.5, large_text: 3, ui: 3 } as const;

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrastRatio(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort(
    (left, right) => right - left,
  ) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export interface ContrastResult {
  foreground: string;
  background: string;
  use: keyof typeof MINIMUM_CONTRAST;
  /** Absent when a token is not part of the palette. */
  ratio?: number;
  passes: boolean;
}

export function checkContrast(system: DesignSystem): ContrastResult[] {
  const palette = new Map(
    system.colors.map((item) => [item.token, item.value]),
  );
  return (system.contrastPairs ?? []).map((pair) => {
    const foreground = palette.get(pair.foreground);
    const background = palette.get(pair.background);
    if (!foreground || !background) return { ...pair, passes: false };
    const ratio = contrastRatio(foreground, background);
    return { ...pair, ratio, passes: ratio >= MINIMUM_CONTRAST[pair.use] };
  });
}
