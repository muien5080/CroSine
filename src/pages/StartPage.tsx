import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card } from '../components'
import { useAuditDraft } from '../context/AuditDraftContext'
import './StartPage.css'

type SignInStage = 'email' | 'check_email' | 'company_setup' | 'signed_in'

const INDUSTRIES = [
  'Freight and logistics',
  'Wholesale and distribution',
  'Construction',
  'Other',
] as const

const MONTHLY_INVOICE_RANGES = [
  '1 – 25 invoices',
  '26 – 100 invoices',
  '101 – 500 invoices',
  'More than 500 invoices',
] as const

function validateEmail(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return 'Please enter your email address.'
  }
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  if (!emailPattern.test(trimmed)) {
    return 'Please enter a valid email address, like name@company.com.'
  }
  return null
}

/**
 * Simulated passwordless sign-in and first-visit company setup flow.
 */
export function StartPage() {
  const emailId = useId()
  const companyId = useId()
  const industryId = useId()
  const volumeId = useId()
  const consentId = useId()

  const {
    contractFiles,
    invoiceFiles,
    signedInEmail,
    setSignedInEmail,
    companyProfile,
    setCompanyProfile,
    hasCompletedOnboarding,
    setHasCompletedOnboarding,
  } = useAuditDraft()

  const [stage, setStage] = useState<SignInStage>(() =>
    signedInEmail && hasCompletedOnboarding ? 'signed_in' : 'email',
  )

  // Step 1 state
  const [email, setEmail] = useState(signedInEmail ?? '')
  const [emailTouched, setEmailTouched] = useState(false)
  const [resendCount, setResendCount] = useState(0)

  // Step 2 state
  const [companyName, setCompanyName] = useState(
    companyProfile?.companyName ?? '',
  )
  const [industry, setIndustry] = useState(companyProfile?.industry ?? '')
  const [monthlyInvoices, setMonthlyInvoices] = useState(
    companyProfile?.monthlyInvoices ?? '',
  )
  const [agreedToProcessing, setAgreedToProcessing] = useState(
    companyProfile?.agreedToProcessing ?? false,
  )
  const [step2Touched, setStep2Touched] = useState({
    companyName: false,
    industry: false,
    monthlyInvoices: false,
    agreedToProcessing: false,
  })

  const emailError = emailTouched ? validateEmail(email) : null

  const companyNameError =
    step2Touched.companyName && companyName.trim().length < 2
      ? 'Please enter your company name.'
      : null

  const industryError =
    step2Touched.industry && !industry ? 'Please choose your industry.' : null

  const monthlyInvoicesError =
    step2Touched.monthlyInvoices && !monthlyInvoices
      ? 'Please select how many invoices you handle per month.'
      : null

  const consentError =
    step2Touched.agreedToProcessing && !agreedToProcessing
      ? 'Please check this box to confirm before continuing.'
      : null

  const isStep2Valid =
    companyName.trim().length >= 2 &&
    Boolean(industry) &&
    Boolean(monthlyInvoices) &&
    agreedToProcessing

  const savedFileNames = [
    ...contractFiles.map((file) => file.name),
    ...invoiceFiles.map((file) => file.name),
  ]

  const handleEmailSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setEmailTouched(true)
    if (validateEmail(email)) {
      return
    }
    setResendCount(0)
    setStage('check_email')
  }

  const handleOpenSimulatedLink = () => {
    const cleanEmail = email.trim()
    setSignedInEmail(cleanEmail)
    if (hasCompletedOnboarding) {
      setStage('signed_in')
    } else {
      setStage('company_setup')
    }
  }

  const handleStep2Submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setStep2Touched({
      companyName: true,
      industry: true,
      monthlyInvoices: true,
      agreedToProcessing: true,
    })
    if (!isStep2Valid) {
      return
    }

    setCompanyProfile({
      companyName: companyName.trim(),
      industry,
      monthlyInvoices,
      agreedToProcessing,
    })
    setHasCompletedOnboarding(true)
    setStage('signed_in')
  }

  const handleSignOut = () => {
    setSignedInEmail(null)
    setResendCount(0)
    setEmailTouched(false)
    setStage('email')
  }

  return (
    <div className="cs-start">
      {savedFileNames.length > 0 && (
        <div className="cs-start__saved-files" role="status">
          <strong>Files kept ready:</strong> {savedFileNames.join(', ')} (
          {contractFiles.length} rate{' '}
          {contractFiles.length === 1 ? 'sheet' : 'sheets'},{' '}
          {invoiceFiles.length}{' '}
          {invoiceFiles.length === 1 ? 'invoice' : 'invoices'})
        </div>
      )}

      {stage === 'email' && (
        <Card padding="lg" className="cs-start__card">
          <div className="cs-start__header">
            <span className="cs-start__eyebrow">Step 1 of 2 · Sign in</span>
            <h1 className="cs-start__title">Sign in</h1>
            <p className="cs-start__subtitle">
              Enter your work email and we will send you a one-time link. No
              password needed.
            </p>
          </div>

          <form
            className="cs-start__form"
            onSubmit={handleEmailSubmit}
            noValidate
          >
            <div className="cs-start__field">
              <label htmlFor={emailId} className="cs-start__label">
                Work email
              </label>
              <input
                id={emailId}
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                onBlur={() => setEmailTouched(true)}
                placeholder="you@company.com"
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? `${emailId}-error` : undefined}
                className={[
                  'cs-start__input',
                  emailError ? 'cs-start__control--invalid' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
              {emailError && (
                <span
                  id={`${emailId}-error`}
                  className="cs-start__error"
                  role="alert"
                >
                  {emailError}
                </span>
              )}
            </div>

            <div className="cs-start__actions">
              <Button type="submit" variant="primary" size="lg" fullWidth>
                Send me a sign-in link
              </Button>
            </div>
          </form>
        </Card>
      )}

      {stage === 'check_email' && (
        <Card padding="lg" className="cs-start__card">
          <div className="cs-start__header">
            <span className="cs-start__eyebrow">Sign-in link sent</span>
            <h1 className="cs-start__title">Check your email</h1>
            <p className="cs-start__subtitle">
              We sent a one-time sign-in link to <strong>{email.trim()}</strong>
              . Open it to continue.
            </p>
          </div>

          <div className="cs-start__actions">
            {resendCount > 0 && (
              <div className="cs-start__status-note" role="status">
                Sent another sign-in link to {email.trim()}.
              </div>
            )}

            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleOpenSimulatedLink}
            >
              Open sign-in link (simulated)
            </Button>

            <div className="cs-start__row-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setResendCount((count) => count + 1)}
              >
                Resend
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setResendCount(0)
                  setStage('email')
                }}
              >
                Use a different email
              </Button>
            </div>
          </div>
        </Card>
      )}

      {stage === 'company_setup' && (
        <Card padding="lg" className="cs-start__card">
          <div className="cs-start__header">
            <span className="cs-start__eyebrow">Step 2 of 2 · First visit</span>
            <h1 className="cs-start__title">Tell us about your company</h1>
            <p className="cs-start__subtitle">
              A few quick details so we can set up your workspace.
            </p>
          </div>

          <form
            className="cs-start__form"
            onSubmit={handleStep2Submit}
            noValidate
          >
            <div className="cs-start__field">
              <label htmlFor={companyId} className="cs-start__label">
                Company name
              </label>
              <input
                id={companyId}
                type="text"
                autoComplete="organization"
                value={companyName}
                onChange={(event) => setCompanyName(event.target.value)}
                onBlur={() =>
                  setStep2Touched((prev) => ({ ...prev, companyName: true }))
                }
                placeholder="Northwind Supply Co."
                aria-invalid={Boolean(companyNameError)}
                aria-describedby={
                  companyNameError ? `${companyId}-error` : undefined
                }
                className={[
                  'cs-start__input',
                  companyNameError ? 'cs-start__control--invalid' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
              {companyNameError && (
                <span
                  id={`${companyId}-error`}
                  className="cs-start__error"
                  role="alert"
                >
                  {companyNameError}
                </span>
              )}
            </div>

            <div className="cs-start__field">
              <label htmlFor={industryId} className="cs-start__label">
                Industry
              </label>
              <select
                id={industryId}
                value={industry}
                onChange={(event) => {
                  setIndustry(event.target.value)
                  setStep2Touched((prev) => ({ ...prev, industry: true }))
                }}
                onBlur={() =>
                  setStep2Touched((prev) => ({ ...prev, industry: true }))
                }
                aria-invalid={Boolean(industryError)}
                aria-describedby={
                  industryError ? `${industryId}-error` : undefined
                }
                className={[
                  'cs-start__select',
                  industryError ? 'cs-start__control--invalid' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <option value="">Select an industry</option>
                {INDUSTRIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              {industryError && (
                <span
                  id={`${industryId}-error`}
                  className="cs-start__error"
                  role="alert"
                >
                  {industryError}
                </span>
              )}
            </div>

            <div className="cs-start__field">
              <label htmlFor={volumeId} className="cs-start__label">
                Approximate invoices per month
              </label>
              <select
                id={volumeId}
                value={monthlyInvoices}
                onChange={(event) => {
                  setMonthlyInvoices(event.target.value)
                  setStep2Touched((prev) => ({
                    ...prev,
                    monthlyInvoices: true,
                  }))
                }}
                onBlur={() =>
                  setStep2Touched((prev) => ({
                    ...prev,
                    monthlyInvoices: true,
                  }))
                }
                aria-invalid={Boolean(monthlyInvoicesError)}
                aria-describedby={
                  monthlyInvoicesError ? `${volumeId}-error` : undefined
                }
                className={[
                  'cs-start__select',
                  monthlyInvoicesError ? 'cs-start__control--invalid' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <option value="">Select a monthly range</option>
                {MONTHLY_INVOICE_RANGES.map((range) => (
                  <option key={range} value={range}>
                    {range}
                  </option>
                ))}
              </select>
              {monthlyInvoicesError && (
                <span
                  id={`${volumeId}-error`}
                  className="cs-start__error"
                  role="alert"
                >
                  {monthlyInvoicesError}
                </span>
              )}
            </div>

            <div className="cs-start__checkbox-wrap">
              <label htmlFor={consentId} className="cs-start__checkbox-label">
                <input
                  id={consentId}
                  type="checkbox"
                  checked={agreedToProcessing}
                  onChange={(event) => {
                    setAgreedToProcessing(event.target.checked)
                    setStep2Touched((prev) => ({
                      ...prev,
                      agreedToProcessing: true,
                    }))
                  }}
                  aria-invalid={Boolean(consentError)}
                  aria-describedby={
                    consentError ? `${consentId}-error` : undefined
                  }
                  className="cs-start__checkbox"
                />
                <span>
                  I agree that CroSine may process my documents to produce my
                  audit, and I can ask for them to be deleted at any time.
                </span>
              </label>
              {consentError && (
                <span
                  id={`${consentId}-error`}
                  className="cs-start__error"
                  role="alert"
                >
                  {consentError}
                </span>
              )}
            </div>

            <div className="cs-start__actions">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={!isStep2Valid}
              >
                Continue
              </Button>
            </div>
          </form>
        </Card>
      )}

      {stage === 'signed_in' && (
        <Card padding="lg" className="cs-start__card">
          <div className="cs-start__header">
            <span className="cs-start__eyebrow">Signed in (simulated)</span>
            <h1 className="cs-start__title">You’re ready to run an audit</h1>
            <p className="cs-start__subtitle">
              Signed in as <strong>{signedInEmail}</strong>.
            </p>
          </div>

          <div className="cs-start__form">
            {companyProfile && (
              <div className="cs-start__summary-list">
                <div className="cs-start__summary-item">
                  <span className="cs-start__summary-key">Company</span>
                  <span className="cs-start__summary-val">
                    {companyProfile.companyName}
                  </span>
                </div>
                <div className="cs-start__summary-item">
                  <span className="cs-start__summary-key">Industry</span>
                  <span className="cs-start__summary-val">
                    {companyProfile.industry}
                  </span>
                </div>
                <div className="cs-start__summary-item">
                  <span className="cs-start__summary-key">Monthly volume</span>
                  <span className="cs-start__summary-val">
                    {companyProfile.monthlyInvoices}
                  </span>
                </div>
              </div>
            )}

            <div className="cs-start__row-actions">
              <Button to="/" variant="primary">
                {savedFileNames.length > 0
                  ? 'Return to your uploaded files'
                  : 'Upload invoices'}
              </Button>
              <Button to="/demo" variant="secondary">
                See sample report
              </Button>
              <Button type="button" variant="ghost" onClick={handleSignOut}>
                Sign out
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
