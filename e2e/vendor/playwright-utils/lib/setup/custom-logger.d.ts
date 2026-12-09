/**
 * custom-logger.ts: This module provides a custom logger for Playwright tests. It implements the Reporter interface from Playwright
 * and uses the Winston logging library to provide detailed logs for test execution. The logger includes custom colors
 * for different log levels and can be configured to log to the console or a file.
 */
import { Reporter, TestCase, TestError, TestResult } from '@playwright/test/reporter';
import winston from 'winston';
/**
 * Logger configuration
 */
export declare const logger: winston.Logger;
/**
 * CustomLogger class that implements the Reporter interface from Playwright
 */
export default class CustomLogger implements Reporter {
    /**
     * Logs the start of a test case
     * @param {TestCase} test - The test case that is starting
     */
    onTestBegin(test: TestCase): void;
    /**
     * Logs the end of a test case
     * @param {TestCase} test - The test case that ended
     * @param {TestResult} result - The result of the test case
     */
    onTestEnd(test: TestCase, result: TestResult): void;
    /**
     * Logs an error
     * @param {TestError} error - The error
     */
    onError(error: TestError): void;
}
//# sourceMappingURL=custom-logger.d.ts.map