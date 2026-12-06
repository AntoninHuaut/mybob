/// <reference types="vite/client" />

/** Set by Vite. Normal builds publish only the generic demonstration. */
declare const __PUBLIC_BUILD__: boolean;

/** Set by Vite. Private mode lists the local `private-*.json` projects to load. */
declare const __PRIVATE_PROJECTS__: string[];

declare module 'basecoat-css/*';

interface Window {
  basecoat?: {
    initAll(options?: { force?: boolean }): void;
    refresh(element: Element | null): void;
    start(): void;
  };
}
