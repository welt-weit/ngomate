import { createContext, useContext } from 'react'
import { type Translate, english } from './index.js'

/** The person's language for the parts of the screen that are always there. */
export const UiWords = createContext<Translate>(english)
export const useUi = () => useContext(UiWords)
