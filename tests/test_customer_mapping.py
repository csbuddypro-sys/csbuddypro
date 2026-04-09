import time
import pytest
from playwright.sync_api import expect
from utils.auth import login


def _non_placeholder_values(page, selector):
    values = page.locator(f"{selector} option").evaluate_all("els => els.map(e => e.value)")
    return [v for v in values if v and v != "all"]


@pytest.mark.regression
def test_ticket_requires_customer_mapping(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    page.goto(f"{cfg.base_url}/tickets")
    page.click("#tickets-create-btn")

    # Fill title only; customer/requester should block submit by required fields.
    page.fill("#create-ticket-title", f"MAPPING-{int(time.time())}")
    page.click("#create-ticket-submit")
    expect(page.locator("#create-ticket-modal")).to_be_visible()


@pytest.mark.regression
def test_ticket_created_with_customer_is_visible_under_customer_filter(page, cfg):
    login(page, cfg.base_url, cfg.admin_email, cfg.admin_password)
    page.goto(f"{cfg.base_url}/tickets")

    page.click("#tickets-create-btn")
    account_values = _non_placeholder_values(page, "#create-ticket-customer")
    if not account_values:
        pytest.skip("No customers found")
    customer_id = account_values[0]
    page.select_option("#create-ticket-customer", customer_id)

    requester_values = _non_placeholder_values(page, "#create-ticket-requester")
    if not requester_values:
        pytest.skip("No portal requesters found")
    page.select_option("#create-ticket-requester", requester_values[0])

    title = f"MAP-VIS-{int(time.time())}"
    page.fill("#create-ticket-title", title)
    page.click("#create-ticket-submit")

    expect(page.locator("tr.ticket-row", has_text=title)).to_be_visible(timeout=15000)
    page.select_option("#tickets-customer-filter", customer_id)
    expect(page.locator("tr.ticket-row", has_text=title)).to_be_visible(timeout=15000)
