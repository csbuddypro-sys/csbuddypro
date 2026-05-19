from playwright.sync_api import Page, expect


def login(page: Page, base_url: str, email: str, password: str) -> None:
    page.goto(f"{base_url}/login", wait_until="domcontentloaded")
    expect(page.locator("#login-email")).to_be_visible()
    page.fill("#login-email", email)
    page.fill("#login-password", password)
    page.click("#login-submit")
    page.wait_for_load_state("networkidle")


def logout(page: Page) -> None:
    page.get_by_role("button", name="Logout").click()
    expect(page.locator("#login-submit")).to_be_visible()
