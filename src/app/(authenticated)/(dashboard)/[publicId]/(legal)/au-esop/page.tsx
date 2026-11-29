import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Australian ESOP & Valuation",
};

/**
 * The Australian counterpart to the US 409A valuation and 3921 grant pages.
 *
 * This is a template and a summary of the Australian framework, not legal or tax advice — the same
 * standing as the 409A/3921 pages it sits next to.
 */
const LegalAuEsopPage = () => {
  return (
    <div className="space-y-6 text-sm leading-relaxed">
      <header>
        <h3 className="font-medium">Australian employee share options and valuation</h3>
        <p className="text-muted-foreground">
          The Australian counterpart to the US 409A valuation and 3921 grant pages. This page is a
          template and a summary of the framework — it is not legal or tax advice, and it does not
          replace advice from an Australian lawyer or tax adviser.
        </p>
      </header>

      <section>
        <h4 className="font-medium">What replaces the US 409A valuation</h4>
        <p>
          There is no Australian equivalent of IRC §409A, and an Australian company does not have to
          set a valuation before it grants options. The Australian rules are different: the grant is
          an agreement under the <strong>Corporations Act 2001 (Cth)</strong>, options are issued
          under a <strong>company share option plan (CSOP)</strong>, and the company generally needs
          shareholder approval (ordinary resolution, or special resolution if the plan gives the
          company power to issue shares without a further approval, or to vary the plan).
        </p>
        <p>
          If the options are issued to employees of a company listed on the ASX, the corporate
          governance guidelines and the listing rules apply as well — including the additional
          approvals and disclosure required for option schemes and employee benefit schemes, and the
          usual requirement to obtain a legal and tax opinion before an options scheme is approved.
        </p>
      </section>

      <section>
        <h4 className="font-medium">Where the value has to be evidenced anyway</h4>
        <p>
          Even though there is no statutory valuation requirement, the value has to be defensible:
        </p>
        <ul className="ml-5 list-disc">
          <li>
            <strong>Division 913 valuations</strong> — if the company is a subsidiary of a foreign
            parent, or if an overseas parent buys the shares, a valuation under Division 913 of the
            Corporations Act 2001 may be required, done by a valuer approved by the ATO and lodged
            with ASIC.
          </li>
          <li>
            <strong>Australian tax</strong> — the ATO's valuation guidelines (valuation 1104 for
            employee shares and options) are the reference for what is accepted as market value,
            fair value and value for the purposes of the tax rules, including when an employee is
            taxed on the exercise of an option.
          </li>
          <li>
            <strong>ASX Listing Rules</strong> — for listed companies, the Listing Rules set out
            when a security issue needs shareholder approval and when an options scheme needs
            shareholder approval and an independent expert's valuation report.
          </li>
        </ul>
      </section>

      <section>
        <h4 className="font-medium">What replaces the US 3921 grant page</h4>
        <p>
          A US 3921 notice is the statement of the terms of a restricted stock grant. The Australian
          equivalent is the <strong>grant agreement and the CSOP rules</strong> that sit behind it:
        </p>
        <ul className="ml-5 list-disc">
          <li>the plan document (the CSOP), which the shareholders approve;</li>
          <li>
            the option or share terms for each grant — number of securities, exercise price, vesting
            conditions, expiry date, and the leaver's provisions (what happens on resignation or
            redundancy);
          </li>
          <li>
            a deed poll or the exercise form that evidences the grant, together with the
            company&apos;s register of option holders;
          </li>
          <li>
            the securities law disclosure: the grant, the number of securities and the terms must be
            disclosed to ASX under the Listing Rules (Appendix 3Y for ASX companies) and reported to
            shareholders.
          </li>
        </ul>
      </section>

      <section>
        <h4 className="font-medium">What the cap table records for an Australian company</h4>
        <ul className="ml-5 list-disc">
          <li>
            the entity type, using the names the Australian Business Register publishes (Australian
            Private Company, Australian Public Company, and the other registered entity types);
          </li>
          <li>
            the tax identifier: ABN (11 digits, issued by the ATO), ACN (9 digits, issued by ASIC),
            BRN (9 digits, issued by a state or territory business register) or TFN (9 digits,
            issued by the ATO);
          </li>
          <li>
            the securities legend, which for an Australian company is the transfer restriction under
            section 254 of the Corporations Act 2001 rather than a US Securities Act legend;
          </li>
          <li>
            the reporting currency, which for an Australian company is AUD, and the share class and
            option terms as granted.
          </li>
        </ul>
      </section>
    </div>
  );
};

export default LegalAuEsopPage;
