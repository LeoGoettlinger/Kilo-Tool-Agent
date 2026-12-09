import { PlaywrightTestConfig } from '@playwright/test';
export declare const AnacondaConfigDefaults: PlaywrightTestConfig;
/** Shared `use` options for Anaconda Playwright projects. */
export declare const AnacondaProjectDefaults: {
    /**
     * Test ID attribute for `page.getByTestId()` / `getLocatorByTestId()`.
     * Playwright's upstream default is `data-testid`; Anaconda QA projects use `data-qa-id`.
     */
    testIdAttribute: string;
    extraHTTPHeaders: {
        'CF-Access-Client-Id': string;
        'CF-Access-Client-Secret': string;
        'qa-test': string;
    };
    ignoreHTTPSErrors: boolean;
    acceptDownloads: boolean;
    actionTimeout: number;
    navigationTimeout: number;
};
//# sourceMappingURL=config.d.ts.map