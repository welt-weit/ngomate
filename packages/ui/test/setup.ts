import { configure } from '@testing-library/react'

// How long a query waits for a screen to appear (the library's own default is one second).
configure({ asyncUtilTimeout: 5000 })
