"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnacondaProjectDefaults = exports.AnacondaConfigDefaults = void 0;
const constants_1 = require("../constants");
exports.AnacondaConfigDefaults = {
    /**
     * Determines whether to run tests within each spec file in parallel, in addition to running the spec files themselves in parallel.
     * See https://playwright.dev/docs/api/class-testconfig#testconfig-fullyparallel
     */
    fullyParallel: false,
    /**
     * Whether to fail the build on CI if you accidentally left test.only in the source code.
     * See https://playwright.dev/docs/api/class-testconfig#testconfig-forbidonly
     */
    forbidOnly: !!process.env.CI,
    /**
     * The number of times to retry failed tests. Retries value is only set to happen on CI.
     * See https://playwright.dev/docs/api/class-testconfig#testconfig-retries
     */
    retries: process.env.CI ? 2 : 0,
    /**
     * The number of worker threads to use for running tests. This is set to a different value on CI.
     * See https://playwright.dev/docs/api/class-testconfig#testconfig-workers
     */
    workers: process.env.CI ? 3 : 6,
    /*  Note: Add allure-playwright report */
    /**
     * The reporter to use. This can be set to use a different value on CI.
     * See https://playwright.dev/docs/test-reporters
     */
    reporter: [['html', { open: 'never' }], ['dot']],
    /**
     * Shared settings for all the projects below.
     * See https://playwright.dev/docs/api/class-testoptions
     */
    timeout: constants_1.TEST_TIMEOUT,
    expect: {
        timeout: constants_1.EXPECT_TIMEOUT,
    },
};
// TODO(rmyers): figure out the types for these
/** Shared `use` options for Anaconda Playwright projects. */
exports.AnacondaProjectDefaults = {
    /**
     * Test ID attribute for `page.getByTestId()` / `getLocatorByTestId()`.
     * Playwright's upstream default is `data-testid`; Anaconda QA projects use `data-qa-id`.
     */
    testIdAttribute: 'data-qa-id',
    /* Sets extra headers for CloudFlare. */
    extraHTTPHeaders: {
        'CF-Access-Client-Id': process.env.CF_CLIENT_ID ?? '',
        'CF-Access-Client-Secret': process.env.CF_CLIENT_SECRET ?? '',
        // custom header for cloudfare, i am not a robot issue
        'qa-test': 'automation',
    },
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
    /* Sets a timeout for actions like click, fill, select to prevent long-running operations. */
    actionTimeout: constants_1.ACTION_TIMEOUT,
    /* Sets a timeout for page loading navigation like goto URL, go back, reload, waitForNavigation to prevent long page loads. */
    navigationTimeout: constants_1.NAVIGATION_TIMEOUT,
};
//# sourceMappingURL=config.js.map