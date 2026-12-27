-- ============================================================================
-- Orbis Equity — Quality & Valuation (Find Great Stocks compounders module)
-- financial_annual_history: normalized FY fundamentals for 10Y+ metrics
-- quality_valuation_metrics: one row per symbol with layout metrics + DCF
-- ============================================================================

CREATE TABLE financial_annual_history (
    symbol              TEXT        NOT NULL,
    fiscal_year_end     DATE        NOT NULL,
    fiscal_year         SMALLINT,
    revenue             DOUBLE PRECISION,
    net_income          DOUBLE PRECISION,
    operating_income    DOUBLE PRECISION,
    interest_expense    DOUBLE PRECISION,
    total_assets        DOUBLE PRECISION,
    total_equity        DOUBLE PRECISION,
    cash_and_equivalents DOUBLE PRECISION,
    short_term_debt     DOUBLE PRECISION,
    long_term_debt      DOUBLE PRECISION,
    operating_cash_flow DOUBLE PRECISION,
    capex               DOUBLE PRECISION,
    free_cash_flow      DOUBLE PRECISION,
    reported_currency   TEXT        DEFAULT 'USD',
    source              TEXT        DEFAULT 'sec',
    filing_date         DATE,
    updated_at          TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (symbol, fiscal_year_end)
);

CREATE INDEX idx_financial_annual_history_symbol_fye
    ON financial_annual_history (symbol, fiscal_year_end DESC);

CREATE TABLE quality_valuation_metrics (
    symbol                      TEXT        PRIMARY KEY,
    company_name                TEXT,
    sector                      TEXT,
    industry                    TEXT,
    tier                        TEXT,
    market_cap                  DOUBLE PRECISION,
    years_of_history            SMALLINT    DEFAULT 0,
    has_sufficient_history      BOOLEAN     DEFAULT false,
    is_financial_sector         BOOLEAN     DEFAULT false,

    -- Compounders (ROIC)
    roic_latest                 DOUBLE PRECISION,
    roic_avg_10y                DOUBLE PRECISION,
    roic_volatility_10y         DOUBLE PRECISION,
    roic_stability_ratio        DOUBLE PRECISION,
    roic_stability_score        SMALLINT,
    history_roic_10y            JSONB,

    -- FCF quality
    fcf_latest                  DOUBLE PRECISION,
    fcf_margin_latest           DOUBLE PRECISION,
    fcf_margin_median_10y       DOUBLE PRECISION,
    history_fcf_margin_10y      JSONB,

    -- Balance sheet
    debt_to_equity              DOUBLE PRECISION,
    interest_coverage           DOUBLE PRECISION,
    cash_to_debt                DOUBLE PRECISION,
    fcf_to_debt                 DOUBLE PRECISION,

    -- DuPont ROE
    roe_latest                  DOUBLE PRECISION,
    net_profit_margin           DOUBLE PRECISION,
    asset_turnover              DOUBLE PRECISION,
    financial_leverage          DOUBLE PRECISION,
    dupont_revenue              DOUBLE PRECISION,
    dupont_net_income           DOUBLE PRECISION,
    dupont_total_assets         DOUBLE PRECISION,
    dupont_total_equity         DOUBLE PRECISION,

    -- Return on risk (annualized CAGR / max drawdown)
    return_on_risk_3y           DOUBLE PRECISION,
    return_on_risk_5y           DOUBLE PRECISION,
    return_on_risk_10y          DOUBLE PRECISION,

    -- 10Y growth
    revenue_cagr_10y            DOUBLE PRECISION,
    earnings_cagr_10y           DOUBLE PRECISION,
    fcf_cagr_10y                DOUBLE PRECISION,
    history_revenue_10y         JSONB,

    -- DCF (latest positive annual FCF; 10Y growth = capped revenue CAGR)
    dcf_value                   DOUBLE PRECISION,
    dcf_margin_of_safety        DOUBLE PRECISION,
    dcf_fcf_basis               DOUBLE PRECISION,
    dcf_growth_rate_used        DOUBLE PRECISION,

    -- Reverse DCF
    reverse_dcf_implied_growth  DOUBLE PRECISION,
    reverse_dcf_revenue_cagr    DOUBLE PRECISION,
    reverse_dcf_spread          DOUBLE PRECISION,
    reverse_dcf_verdict         TEXT,

    computed_at                 TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_qvm_market_cap ON quality_valuation_metrics (market_cap DESC NULLS LAST);
CREATE INDEX idx_qvm_sector ON quality_valuation_metrics (sector);
CREATE INDEX idx_qvm_tier ON quality_valuation_metrics (tier);
CREATE INDEX idx_qvm_roic_stability ON quality_valuation_metrics (roic_stability_score DESC NULLS LAST);
CREATE INDEX idx_qvm_dcf_mos ON quality_valuation_metrics (dcf_margin_of_safety DESC NULLS LAST);
CREATE INDEX idx_qvm_reverse_spread ON quality_valuation_metrics (reverse_dcf_spread DESC NULLS LAST);

ALTER TABLE financial_annual_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE quality_valuation_metrics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anon_read" ON financial_annual_history FOR SELECT TO anon USING (true);
CREATE POLICY "service_all" ON financial_annual_history FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "anon_read" ON quality_valuation_metrics FOR SELECT TO anon USING (true);
CREATE POLICY "service_all" ON quality_valuation_metrics FOR ALL TO service_role USING (true) WITH CHECK (true);