import { chromium } from 'playwright-core'
export const launch=()=>chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true})
