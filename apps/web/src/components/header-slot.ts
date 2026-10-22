import { createContext } from "react";

/** The middle of the top bar, where a page can place its own controls (the place search). */
export const HeaderSlot = createContext<HTMLElement | null>(null);
