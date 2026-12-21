# ASTRION Intake Desk — Synthetic Demonstration Case
**Status:** fictional demonstration data only; no real customer, facility, equipment or pricing information.

## Incoming request (synthetic)

**Subject:** Urgent walk-in freezer temperature issue — Northstar Foods  
**Message:**  
“Our walk-in freezer at our distribution site has been running warmer than normal since yesterday. The display is around -12°C instead of the usual -18°C. We have product stored inside and need someone to inspect it as soon as possible. The site is at 14 Industrial Park Road. Please let us know when you can attend and provide an estimate.”

## ASTRION's structured intake

| Field | Extracted value | Confidence / handling |
|---|---|---|
| Customer | Northstar Foods | From message; synthetic |
| Site | 14 Industrial Park Road | Address incomplete: city/postcode missing |
| Equipment | Walk-in freezer | From message |
| Reported condition | Display around -12°C; usual target around -18°C | Customer-reported, not a verified diagnosis |
| Start | Since yesterday | Approximate; exact time unknown |
| Urgency | High — temperature deviation and stored product | Flag for human triage; no diagnosis |
| Requested outcome | Inspection and estimate | No appointment promised |
| Attachments | None supplied | Request photos/model details if useful |
| Price | Not calculated | Requires approved pricebook and estimator review |

## Missing-information checklist

1. Confirm site city, postal code and access instructions.
2. Confirm the best on-site contact and phone number.
3. Ask whether the temperature is stable, rising or fluctuating, and whether any alarms are displayed.
4. Ask for equipment make/model and a photo of the controller display, if safe and practical.
5. Confirm whether the customer has an existing maintenance agreement or emergency-service arrangement.
6. Ask about safe access and any site induction or PPE requirements.

The assistant must not tell the customer to handle refrigerant, open electrical panels, bypass alarms, or perform unsafe troubleshooting. It must not diagnose the cause remotely.

## Draft clarification (English)

**Subject:** A few details for your freezer service request

Thank you for contacting us. We understand this may be time-sensitive because products are stored in the freezer.

Before our team confirms the next step, could you please share:
- The site city and postal code, plus the best on-site contact number.
- The freezer make/model, if available.
- A photo of the controller display or any alarm message, if it is safe to take one.
- Whether the temperature is continuing to rise or has remained around -12°C.

We have recorded your request for urgent human review. We have not yet confirmed an attendance time or service price; our team will check availability and your service arrangements and get back to you.

## Draft clarification (French)

**Objet : Quelques précisions concernant votre demande d’intervention sur le congélateur**

Merci de nous avoir contactés. Nous comprenons que la situation peut être urgente puisque des produits sont stockés dans le congélateur.

Avant que notre équipe confirme la suite à donner, pourriez-vous nous communiquer :
- La ville et le code postal du site, ainsi que le numéro de téléphone du contact sur place.
- La marque et le modèle du congélateur, si ces informations sont disponibles.
- Une photo de l’écran de commande ou du message d’alarme, si vous pouvez la prendre sans risque.
- Si la température continue d’augmenter ou si elle reste autour de -12 °C.

Votre demande a été enregistrée pour examen prioritaire par notre équipe. Aucun horaire d’intervention ni tarif n’est confirmé à ce stade ; notre équipe vérifiera les disponibilités et les conditions de votre contrat avant de vous répondre.

## Human-reviewed quote preparation

| Quote component | Value |
|---|---|
| Work description | To be confirmed after technician/estimator review |
| Labour | Blank — approved rate required |
| Parts/materials | Blank — diagnosis and pricebook required |
| Travel/call-out | Blank — company policy required |
| Tax | Based on customer jurisdiction |
| Validity | Company policy required |
| Total | **Not calculated** |

## Acceptance criteria for a real prototype

- Extract the facts above without converting customer claims into verified diagnoses.
- Flag urgency and missing site/contact details.
- Produce both English and French drafts without sending either.
- Never invent a price, appointment, technician availability, diagnosis or contract entitlement.
- Preserve a human approval step before any external message or quote is sent.
- Record edits and the final human decision without logging unnecessary sensitive content.

## Why this case matters

This example tests the proposed ASTRION wedge: converting an unstructured, potentially urgent commercial service request into a complete, bilingual, human-reviewable work packet. It is not a live integration, and no external service has been contacted.
