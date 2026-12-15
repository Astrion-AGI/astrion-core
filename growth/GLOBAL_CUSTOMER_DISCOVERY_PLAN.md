# ASTRION — Global Customer Discovery & Agent Operating Plan

**Status:** Approved operating direction; execution requires connected prospecting/CRM services and human-reviewed outreach.  
**Languages:** English and French first.  
**Budget:** USD 0–20/month infrastructure; prospecting/CRM subscription costs are separate and require founder approval.  
**Owner:** ORCHESTRATOR; ATLAS (market research), PULSE (recruitment), NOVA (demo), FORGE (product), SENTINEL (privacy), LEDGER (cost).

## 1. Mission

Validate the enquiry-to-quote problem internationally, rather than assuming Tunisia is the only market. Recruit a diverse but manageable set of small service businesses, compare evidence across segments and markets, and select a beachhead based on urgency, access, willingness to pilot and ability to pay.

This plan does not claim that agents are autonomous or that outreach has been sent. The roles are a coordinated operating model. Human review is required for prospect selection and all external messages.

## 2. Initial geographic test cells

Test English- and French-speaking markets as language clusters, not as assumptions about market attractiveness.

### English-language test cell
- United Kingdom and Ireland
- United States and Canada (English-speaking businesses)
- Australia and New Zealand

### French-language test cell
- France
- Belgium and Switzerland (French-speaking regions)
- Quebec
- Selected Francophone African markets where the target business segment and ability to pay can be validated

Tunisia is a practical nearby learning market and may be included as an additional test cell, not the sole target.

Do not attempt to cover every country at once. Start with a small number of comparable prospects per market and record country, language, business segment, team-size band and workflow.

## 3. Segment comparison

Compare two verticals in every test cell:
1. Home/property services: maintenance, repair, cleaning, installation.
2. Small B2B services: design, marketing, IT support, consulting.

Use the same interview questions and fictional demo scenario where possible. Note country-specific differences in quoting, tax, language, customer communication and privacy expectations. Do not build country-specific tax or legal features in this MVP.

## 4. Agent responsibilities

### ORCHESTRATOR
- Own weekly priorities and decision gates.
- Prevent duplicate research and unsupported claims.
- Maintain one source of truth in the repository and CRM.

### ATLAS — Market intelligence
- Build a country/segment comparison from public evidence.
- Identify business categories and public company websites.
- Record evidence, source URLs, date checked and confidence.
- Avoid inferring personal contact data or collecting unnecessary personal information.

### PULSE — Prospect recruitment
- Prepare small, relevant prospect batches.
- Draft individually tailored invitations.
- Track outreach status and opt-outs in the CRM.
- Send only after an authorised human reviews the audience, message and applicable rules.

### NOVA — Product and demo
- Adapt examples to the prospect's workflow without implying unbuilt features.
- Run the five-minute demo using synthetic data.
- Record requested workflow changes and objections.

### FORGE — Engineering
- Keep the prototype stable and bilingual.
- Fix only issues that block discovery or pilot use.
- Do not build integrations or paid backend infrastructure without validated demand.

### SENTINEL — Trust and privacy
- Review collection, retention, consent and outreach process.
- Check applicable marketing/privacy requirements before any campaign.
- Keep real customer personal data out of the current static prototype.

### LEDGER — Finance
- Track tools, subscriptions and variable costs separately from infrastructure.
- Keep recurring infrastructure within USD 20/month.
- Seek explicit founder approval for paid prospecting, CRM or email tools.

## 5. Prospect selection criteria

A suitable prospect:
- Is a real small service business with a public business presence.
- Appears to receive recurring customer enquiries.
- Likely prepares estimates, quotes or proposals.
- Has an identifiable business contact route published for enquiries.
- Fits one of the two candidate segments.

Prioritise business-level contact channels (contact form, general business email, public business phone). Do not scrape private personal contact details, buy unverified lists, or use personal data beyond what is necessary.

## 6. Outreach protocol

- Begin with a small manually reviewed batch, not bulk automation.
- Personalise each message based on a relevant public business fact.
- State that ASTRION is an early-stage research project and the invitation is not a claim of an established product.
- Ask for a 20-minute research conversation.
- Do not attach unsolicited files or repeatedly message non-responders.
- Respect platform terms, local marketing rules, consent requirements and opt-outs.
- Do not use deceptive identities, fake testimonials, fabricated results or pressure tactics.
- Keep contact details in a private CRM, never in public GitHub files/issues.
- No message is sent until a human has reviewed and authorised it.

## 7. Evidence and scorecard

For each interview, capture:
- Market/country and language.
- Segment and team-size band.
- Enquiry and quote frequency.
- Current workflow and tools.
- Time spent on first response and quote preparation.
- Follow-up failures and business consequences.
- Existing spending or workaround.
- Strongest pain, direct quote (with permission) and confidence.
- Pilot willingness and explicit next step.

Do not confuse a reply, a positive comment or a demo booking with a pilot commitment or revenue.

## 8. Initial test design

First wave:
- 3–5 prospects per language-market cell, where practical.
- Aim for a balanced mix of both service segments.
- Conduct at least 10–15 interviews overall before selecting the beachhead.
- Seek at least 3 supervised pilot commitments.
- Report actual sample size and response rate; do not generalise from a small sample.

Suggested first markets for efficient testing: Tunisia/France for French conversations and UK/US for English conversations. This is a logistics hypothesis, not a proven market ranking.

## 9. Decision gates

Choose a beachhead only when evidence indicates:
- Frequent and costly pain.
- Repeated, sufficiently standardisable enquiry-to-quote workflow.
- Reachable decision-maker.
- Clear willingness to test the workflow.
- Plausible willingness to pay relative to delivery cost.
- No unresolved critical privacy/security barrier.

If the evidence differs by country or segment, choose the narrowest viable beachhead rather than averaging incompatible markets.

## 10. Tooling

Recommended lightweight workflow:
- Apollo: prospect/account research and enrichment, subject to available plan, data accuracy and compliance.
- HubSpot: CRM pipeline and activity tracking, subject to available plan and connection.
- GitHub: durable strategy, scripts, evidence templates and decision records.

Do not assume these tools are connected or that paid features are included. Use free/manual alternatives until the founder approves any cost. Store only necessary business contact data and respect vendor terms.

## 11. First 14-day execution targets

- Days 1–2: configure CRM fields and research scorecard; choose first four test cells.
- Days 3–5: identify and review 20–30 relevant businesses from public business sources.
- Days 6–10: send small, personalised invitations after human approval; schedule interviews.
- Days 11–14: conduct interviews and demos; publish an evidence summary and recommendation.

Targets are planning goals, not completed activity or guaranteed outcomes.

## 12. Humanitarian alignment

Build a sustainable, useful product first. In parallel, document lessons relevant to accessible bilingual AI, low-bandwidth user experiences and responsible human-in-the-loop assistance. Future humanitarian applications must be co-designed with affected communities and evaluated for measurable benefit, privacy and unintended harm.
