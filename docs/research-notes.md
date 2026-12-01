# Stage 1 research notes

Collected on 2026-11-30 by web search. We preferred official sources (`gov.in`, `rbi.org.in`).

- **Quotes are copied word for word** from the page text the search returned. "…" marks where that text was cut off.
- **Anyone can check a quote** by opening its link.
- **Nothing here is paraphrased into a stronger claim** than the source makes.

## Sources

| # | Source | Link | Exact quote | Supports | Notes |
|---|---|---|---|---|---|
| S1 | GST Council: *Registration under GST Law* (flyer) | https://gstcouncil.gov.in/sites/default/files/e-version-gst-flyers/Registration_under_GST_Law_new.pdf | "In GST registration, the supplier is allotted a 15-digit GST identification number first 2 digits of the GSTIN is the State code, next 10 digits are the PAN of …" | SR2 | Official. Says nothing about the check digit. |
| S1b | GST e-invoice portal: error codes | https://einvoice1.gst.gov.in/others/geterrorcodes/INV | "In the Recipient details, first two digits of the GSTIN should match the state code passed." | SR2 (state code check) | Official. The GST system itself checks the state code against the GSTIN, as our rule does. |
| S2 | Income Tax Department, Mumbai: *About PAN* | https://www.incometaxmumbai.gov.in/pan/about-pan/ | "Fourth character of PAN i.e. "P" in the above PAN represents the status of the PAN holder. "P" stands for Individual, "F" stands for Firm, "C" stands for …" | SR3 | Official regional Income Tax site. |
| S3 | RBI: NEFT FAQs | https://www.rbi.org.in/commonman/english/scripts/FAQs.aspx?Id=274 | "The 5th character is 0 (zero)." | SR4 | Official. |
| S3b | RBI: report (IFSC description) | https://www.rbi.org.in/scripts/PublicationReportDetails.aspx?ID=695 | "The IFSC is an 11 digit alpha numeric code, with the first four digits identifying the bank, fifth is numeric (kept 0) and the last six digits …" | SR4 | Official. |
| S4 | CBIC: CGST Act 2017, section 22 | https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter6/section22_v1.00.html | "(1) Every supplier shall be liable to be registered under this Act in the State or Union territory, other than special category States, from where he makes a taxable supply of goods or services or both, if his aggregate turnover in a financial year exceeds twenty lakh rupees:" | SR1: **challenges it** | Official law text. GST registration is only mandatory above a turnover threshold. |
| S4b | CBIC: *GST: An Update* (May 2019) | https://cbic-gst.gov.in/pdf/01052019-GST-An-Update.pdf | "Registration mandatory for suppliers of goods only if the turnover exceeds Rs.40 lakhs" | SR1: **challenges it** | Official, but from 2019. Current thresholds need re-checking. |
| S5 | RBI: Master Direction on Payment Aggregators | https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896 | "A PA shall undertake customer due diligence (CDD) of its merchants in accordance with MD on KYC." … "From January 1, 2026, merchants should be onboarded in accordance with due diligence requirements prescribed in this MD." | Candidate A (why it matters); SR6 | **Our strongest source.** Checking merchants at onboarding is a regulatory duty for payment aggregators in India. |
| S6 | DD News (Doordarshan), December 2024 | https://ddindia.co.in/2024/12/rbis-mulehunter-ai-proves-successful-in-detecting-fraudulent-bank-accounts/ | "MuleHunter.AI is an advanced AI technology designed to identify and flag mule accounts, which are commonly used in money laundering schemes." | Candidate A (fraud risk) | Public-broadcaster news, not the RBI itself. Shows mule accounts are a recognised fraud route. **Does not** show how often they appear in merchant onboarding. |
| S7 | Business Wire: Harris Poll press release (17 Nov 2026) | https://www.businesswire.com/news/home/20261117982094/en/Only-1-in-10-Americans-Who-Abandons-an-Online-Financial-Application-Returns-to-the-Same-Institution-Harris-Poll-Finds | "The survey finds that 61% of U.S. adults have started an online application for a financial product and walked away, 36% of those who abandoned the application applied for the same type of product at another institution, and only one in 10 tried the application again at the institution they left." | Candidate B (and A) | A commissioned survey of **US consumers**, published as a press release. Indian merchants may behave differently. |

## Not found

- **An official source for the GSTIN check-digit algorithm.** Our check-digit rule stays **[Assumption]**. We tested it against a hand calculation and a published example GSTIN.
- **A source for SR5,** that payouts must go to an account in the merchant's own name. It stays **[Assumption]**.

## What the research changed

1. **SR1 is not true for every merchant (S4, S4b).** Small businesses below the turnover threshold don't need GST registration. We keep "merchants in scope have a GSTIN" as a **scoping assumption**, list it as a known limitation, and make "a PAN-only path for unregistered merchants" a next step.
2. **SR2 (state code and PAN inside the GSTIN), SR3 and SR4 are now [Researched].** The GSTIN check digit is still [Assumption].
3. **Candidate A now has a regulatory basis (S5).** Merchant due diligence at onboarding is required, and has applied to all new merchants since 1 January 2026.
