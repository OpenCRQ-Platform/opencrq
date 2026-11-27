import { createContext, useContext } from 'react';

export const LayoutContext = createContext(false);

export const useIsInsideLayout = () => useContext(LayoutContext);
