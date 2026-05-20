import time
import pytest
from playwright.sync_api import expect
from utils.auth import login


def _open_create_modal(page):
    page.goto("/tickets")
    expect(page.locator("#tickets-create-btn")).to_be_visible(timeout=15000)
    page.click("#tickets-create-btn")
    expect(page.locator("#create-ticket-modal")).to_be_visible(timeout=10000)


def _first_non_placeholder_option_values(page, selector: str):
    values = page.locator(f"{selector} option").evaluate_all("els => els.map(e => e.value)")
    return [v for v in values if v and v != "all"]


@pytest.mark.regression
def test_create_ticket_required_validation(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    _open_create_modal(page)
    page.click("#create-ticket-submit")
    expect(page.locator("#create-ticket-modal")).to_be_visible()


@pytest.mark.regression
def test_create_edit_comment_and_status_flow(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    page.goto(f"{cfg.base_url}/tickets")
    page.wait_for_load_state("networkidle")

    page.click("#tickets-create-btn")
    expect(page.locator("#create-ticket-modal")).to_be_visible()

    account_values = _first_non_placeholder_option_values(page, "#create-ticket-customer")
    if not account_values:
        pytest.skip("No customers available for ticket creation")

    page.select_option("#create-ticket-customer", account_values[0])
    requester_values = _first_non_placeholder_option_values(page, "#create-ticket-requester")
    if not requester_values:
        pytest.skip("No portal requester available for selected customer")
    page.select_option("#create-ticket-requester", requester_values[0])

    title = f"PW-AUTO-{int(time.time())}"
    page.fill("#create-ticket-title", title)
    page.fill("#create-ticket-description", "Playwright automated ticket body")
    page.select_option("#create-ticket-type", "issue")
    page.select_option("#create-ticket-priority", "Medium")
    page.click("#create-ticket-submit")

    row = page.locator("tr.ticket-row", has_text=title)
    expect(row).to_be_visible(timeout=15000)
    row.click()

    expect(page.locator("#ticket-detail-modal")).to_be_visible()
    page.select_option("#ticket-detail-status", "In Progress")
    page.click("#ticket-detail-save")

    page.fill("#ticket-detail-modal textarea[placeholder='Write a comment...']", "Automation comment")
    page.click("#ticket-detail-modal button:has-text('Add Comment')")
    expect(page.get_by_text("Automation comment")).to_be_visible(timeout=10000)


@pytest.mark.regression
def test_duplicate_ticket_prevention(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    page.goto(f"{cfg.base_url}/tickets")
    page.wait_for_load_state("networkidle")

    page.click("#tickets-create-btn")
    account_values = _first_non_placeholder_option_values(page, "#create-ticket-customer")
    if not account_values:
        pytest.skip("No customers available for duplicate ticket check")
    page.select_option("#create-ticket-customer", account_values[0])
    requester_values = _first_non_placeholder_option_values(page, "#create-ticket-requester")
    if not requester_values:
        pytest.skip("No portal requester available")
    page.select_option("#create-ticket-requester", requester_values[0])

    dup_title = f"PW-DUP-{int(time.time())}"
    page.fill("#create-ticket-title", dup_title)
    page.click("#create-ticket-submit")
    page.wait_for_timeout(800)

    page.click("#tickets-create-btn")
    page.select_option("#create-ticket-customer", account_values[0])
    page.select_option("#create-ticket-requester", requester_values[0])
    page.fill("#create-ticket-title", dup_title)
    page.click("#create-ticket-submit")
    expect(page.get_by_text("Duplicate ticket title for this customer")).to_be_visible(timeout=10000)
