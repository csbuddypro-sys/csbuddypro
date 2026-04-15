import pytest
from playwright.sync_api import sync_playwright, Browser, BrowserContext, Page
from utils.config import CONFIG


@pytest.fixture(scope="session")
def playwright_instance():
    with sync_playwright() as p:
        yield p


@pytest.fixture(scope="session")
def browser(playwright_instance) -> Browser:
    browser = playwright_instance.chromium.launch(
        headless=CONFIG.headless,
        slow_mo=CONFIG.slow_mo_ms,
    )
    yield browser
    browser.close()


@pytest.fixture
def context(browser: Browser) -> BrowserContext:
    context = browser.new_context(ignore_https_errors=True)
    yield context
    context.close()


@pytest.fixture
def page(context: BrowserContext) -> Page:
    page = context.new_page()
    yield page


@pytest.fixture(scope="session")
def cfg():
    return CONFIG
