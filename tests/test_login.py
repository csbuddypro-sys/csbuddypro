import pytest
from playwright.sync_api import expect
from utils.auth import login


@pytest.mark.smoke
def test_valid_login_admin(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    expect(page.get_by_text("CS Overview")).to_be_visible(timeout=15000)


@pytest.mark.smoke
def test_invalid_login(page, cfg):
    page.goto(f"{cfg.base_url}/login")
    page.fill("#login-email", "invalid@example.com")
    page.fill("#login-password", "wrong-password")
    page.click("#login-submit")
    expect(page.get_by_text("Invalid email or password")).to_be_visible(timeout=10000)


@pytest.mark.regression
def test_role_based_admin_menu_visibility(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    expect(page.get_by_text("Administration")).to_be_visible(timeout=10000)


@pytest.mark.regression
def test_role_based_user_menu_hidden(page, cfg):
    login(page, cfg.base_url, cfg.user_email, cfg.user_password)
    expect(page.get_by_text("Administration")).not_to_be_visible(timeout=5000)
