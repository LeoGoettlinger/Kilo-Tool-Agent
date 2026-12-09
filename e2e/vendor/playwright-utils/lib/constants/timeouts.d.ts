/**
 * timeouts.ts: This module provides Timeout constants that can be used to override various actions, conditional statements and assertions.
 * Instead of hard coding the timeout when overriding any utility functions, use these Timeout constants.
 */
/**
 * Timeout constant for instant actions/assertions, set to 1000 milliseconds (1 second).
 */
export declare const INSTANT_TIMEOUT = 1000;
/**
 * Timeout constant for small actions/assertions, set to 5000 milliseconds (5 seconds).
 */
export declare const SMALL_TIMEOUT: number;
/**
 * Standard timeout constant, set to 15000 milliseconds (15 seconds).
 */
export declare const STANDARD_TIMEOUT: number;
/**
 * Timeout constant for bigger actions/assertions, set to 30000 milliseconds (30 seconds).
 */
export declare const BIG_TIMEOUT: number;
/**
 * Maximum timeout constant, set to 60000 milliseconds (1 minute).
 */
export declare const MAX_TIMEOUT: number;
/**
 * Timeout constants used in the playwright.config.ts file.
 */
/**
 * Timeout constant for Playwright's expect function, set to 5000 milliseconds (5 seconds).
 */
export declare const EXPECT_TIMEOUT: number;
/**
 * Timeout constant for Playwright's action functions, set to 5000 milliseconds (5 seconds).
 */
export declare const ACTION_TIMEOUT: number;
/**
 * Timeout constant for Playwright's navigation functions, set to 30000 milliseconds (30 seconds).
 */
export declare const NAVIGATION_TIMEOUT: number;
/**
 * Timeout constant for Playwright's test functions, set to 120000 milliseconds (2 minutes).
 */
export declare const TEST_TIMEOUT: number;
//# sourceMappingURL=timeouts.d.ts.map