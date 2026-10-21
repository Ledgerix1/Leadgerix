import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, ClipboardCheck, Eye, FileText, Gauge, Layers3, LifeBuoy, ListChecks,
  Mail, MapPin, Menu, MessageSquare, Moon, PackageCheck, Phone, Search, ShieldCheck, Sun,
  Sparkles, X,
} from "lucide-react";
import useScrollReveal from "../hooks/useScrollReveal.js";
import { PUBLIC_INFO } from "../config/publicInfo.js";
import { PLAN_CONFIG, SUBSCRIPTION_PLANS } from "../config/plans.js";
import { calculateTotal, createCheckoutSummary, formatINR, resolveTier, validateCustomQuantities } from "../utils/pricing.js";
import { submitPublicRequest } from "../services/publicRequests.js";
import BrandLogo from "../components/BrandLogo.jsx";
import PublicRequestHistory from "../components/PublicRequestHistory.jsx";
import { roleDashboardPath } from "../routing.js";

const A = ({ to, onNavigate, children, className = "", ...props }) => (
  <a href={to} className={className} onClick={(event) => {
    if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      onNavigate(to);
    }
  }} {...props}>{children}</a>
);

function Reveal({ as: Tag = "section", className = "", children, delay = 0, ...props }) {
  const ref = useScrollReveal();
  return <Tag ref={ref} className={`scroll-reveal ${className}`} style={{ "--reveal-delay": `${delay}ms` }} {...props}>{children}</Tag>;
}

function Brand({ onNavigate, shortTagline = false, loading = "eager" }) {
  return <A to="/" onNavigate={onNavigate} className="public-brand" aria-label="Leadgerix home">
    <BrandLogo variant="compact" className="public-brand-icon" alt="" width={42} height={42} loading={loading} />
    <span>Leadgerix<small>{shortTagline ? "SPARE PARTS AUDIT" : "SPARE PARTS AUDIT LEDGER"}</small></span>
  </A>;
}

function PublicNav({ path, session, sessionLoading, sessionError, onRetrySession, onNavigate, themeName, setThemeName }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileToggle = useRef(null);
  useEffect(() => setMobileOpen(false), [path]);
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setMobileOpen(false);
      mobileToggle.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);
  const navigateAndClose = (destination) => {
    setMobileOpen(false);
    onNavigate(destination);
  };
  const links = [
    ["Home", "/"], ["Our Software", "/#features"], ["Plans", "/subscriptions"],
    ["Contact", "/contact"], ["Help & Support", "/help"],
  ];
  return <header className="public-nav-wrap">
    <nav className="public-nav" aria-label="Main navigation">
      <Brand onNavigate={onNavigate} shortTagline />
      <div id="public-navigation-links" className={`public-nav-links${mobileOpen ? " is-open" : ""}`}>
        {links.map(([label, href]) => <A key={label} to={href} onNavigate={navigateAndClose} aria-current={path === href || (href === "/" && path === "/") ? "page" : undefined}>{label}</A>)}
        <div className="public-help-menu">
          <button className="public-help-trigger" aria-haspopup="true">More support <ChevronDown size={14} /></button>
          <div className="public-help-dropdown">
            <A to="/support" onNavigate={navigateAndClose}>Submit a support request</A>
            <A to="/complaints" onNavigate={navigateAndClose}>Complaints</A>
            <A to="/feedback" onNavigate={navigateAndClose}>Feedback</A>
          </div>
        </div>
      </div>
      <button
        type="button"
        className="public-theme-toggle"
        aria-label={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`}
        aria-pressed={themeName === "DARK"}
        title={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`}
        onClick={() => setThemeName(themeName === "LIGHT" ? "DARK" : "LIGHT")}
      >
        {themeName === "LIGHT" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
        <span>{themeName === "LIGHT" ? "Dark mode" : "Light mode"}</span>
      </button>
      {sessionLoading ? <span className="public-nav-cta" role="status">Restoring session…</span> : sessionError
        ? <button type="button" className="public-nav-cta" onClick={onRetrySession}>Retry session <ArrowUpRight size={15} /></button>
        : <A to={session ? roleDashboardPath(session) : "/login"} onNavigate={navigateAndClose} className="public-nav-cta">{session ? "Dashboard" : "Login to Leadgerix"}<ArrowUpRight size={15} /></A>}
      <button ref={mobileToggle} className="public-mobile-toggle" type="button" aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={mobileOpen} aria-controls="public-navigation-links" onClick={() => setMobileOpen((open) => !open)}>
        {mobileOpen ? <X size={21} /> : <Menu size={21} />}
      </button>
    </nav>
  </header>;
}

function PublicFooter({ onNavigate }) {
  return <footer className="public-footer">
    <div className="public-footer-main">
      <div className="public-footer-brand"><Brand onNavigate={onNavigate} loading="lazy" /><p>A structured workspace for spare-parts stock audits, counting, and review.</p></div>
      <div><h3>Explore</h3><A to="/" onNavigate={onNavigate}>Home</A><A to="/#features" onNavigate={onNavigate}>Our software</A><A to="/subscriptions" onNavigate={onNavigate}>Subscription plans</A></div>
      <div><h3>Support</h3><A to="/contact" onNavigate={onNavigate}>Contact us</A><A to="/help" onNavigate={onNavigate}>Help centre</A><A to="/support" onNavigate={onNavigate}>Support request</A><A to="/complaints" onNavigate={onNavigate}>Complaints</A><A to="/feedback" onNavigate={onNavigate}>Feedback</A><A to="/login" onNavigate={onNavigate}>Login</A></div>
      <div className="public-footer-contact"><h3>Get in touch</h3><a href={`mailto:${PUBLIC_INFO.email}`}>{PUBLIC_INFO.email}</a>{PUBLIC_INFO.phones.map((phone) => <a key={phone.href} href={phone.href}>{phone.display}</a>)}<span>{PUBLIC_INFO.address}</span></div>
    </div>
    <div className="public-footer-bottom"><span>© {new Date().getFullYear()} Leadgerix</span><span>Structured stock audits for dealership teams.</span></div>
  </footer>;
}

function ButtonLink({ to, onNavigate, children, variant = "primary", ...props }) {
  return <A to={to} onNavigate={onNavigate} className={`public-button public-button-${variant}`} {...props}>{children}</A>;
}

function HomePage({ onNavigate }) {
  const problems = [
    [Layers3, "Scattered counting sheets", "Part counts and notes can end up across separate files and workspaces."],
    [ListChecks, "Repeated reconciliation", "Teams may need to compare physical counts against part masters by hand."],
    [Eye, "Exceptions are easy to miss", "Unmatched part numbers can get buried in a long list of entries."],
    [Gauge, "Limited consolidated visibility", "Managers need a clearer way to review progress and recorded stock."],
  ];
  const features = [
    [Gauge, "Audit dashboard", "Review key inventory totals and recent counting activity in one view."],
    [PackageCheck, "Part master", "Maintain part numbers, descriptions, and unit prices for matching."],
    [ClipboardCheck, "Counting entry", "Record physical quantities, storage locations, and remarks."],
    [FileText, "Live audit sheet", "Review recorded stock with part, location, quantity, and valuation details."],
    [Sparkles, "Indicative valuation", "Use the unit price in the part master to calculate a recorded stock value."],
    [Search, "Unmatched-part review", "Find counts whose part number does not match an active master listing."],
  ];
  const flow = [
    ["01", "Set up", "Maintain part masters with part numbers and prices."],
    ["02", "Count", "Record physical quantity, location, and remarks."],
    ["03", "Review", "Review and correct records according to the user's role."],
    ["04", "Identify", "Find unmatched part numbers and follow up."],
  ];
  return <>
    <main>
      <section className="public-hero">
        <div className="public-hero-orbit public-hero-orbit-one" /><div className="public-hero-orbit public-hero-orbit-two" />
        <div className="public-container public-hero-grid">
          <div className="public-hero-copy">
            <BrandLogo variant="full" className="public-hero-logo" alt="Leadgerix — Spare Parts Audit Ledger" width={240} height={240} />
            <span className="public-eyebrow"><Sparkles size={14} /> Inventory audit workspace</span>
            <h1>Bring clarity, control and consistency to <em>spare parts audits.</em></h1>
            <p>Organise part masters, physical counting, review, and follow-up for unmatched stock records in one structured workflow.</p>
            <div className="public-hero-actions"><ButtonLink to="/#features" onNavigate={onNavigate}>Explore Leadgerix <ArrowRight size={17} /></ButtonLink><ButtonLink to="/login" onNavigate={onNavigate} variant="quiet">Login to Dashboard <ArrowUpRight size={16} /></ButtonLink></div>
            <A to="/contact?type=demo" onNavigate={onNavigate} className="public-text-link">Request a demo <ArrowRight size={15} /></A>
            <div className="public-hero-proof"><span><Check size={14} /> Structured count records</span><span><Check size={14} /> Role-aware review</span><span><Check size={14} /> Unmatched part follow-up</span></div>
          </div>
          <div className="public-preview-wrap" aria-label="Illustrative Leadgerix audit dashboard preview">
            <div className="public-preview-glow" />
            <div className="public-preview-window">
              <div className="preview-topbar"><div className="preview-brand-dot"><BrandLogo variant="mark" alt="" width={20} height={20} /></div><div><strong>Leadgerix</strong><small>Inventory overview</small></div><span className="preview-live-pill"><i /> Illustrative</span></div>
              <div className="preview-content">
                <div className="preview-heading"><div><small>WORKSPACE OVERVIEW</small><h2>Audit dashboard</h2></div><span className="preview-date">Sample view</span></div>
                <div className="preview-kpis"><div><span>Parts in master</span><strong>2,480</strong><small>Illustrative data</small></div><div><span>Count entries</span><strong>1,936</strong><small>Illustrative data</small></div><div><span>Review flags</span><strong className="preview-pink">24</strong><small>Illustrative data</small></div></div>
                <div className="preview-table"><div className="preview-table-head"><span>PART NUMBER</span><span>LOCATION</span><span>QTY</span><span>STATUS</span></div>
                  {[["8-97123-456-0", "A-03", "12", "Matched"], ["04465-0K240", "B-11", "4", "Matched"], ["LX-EXAMPLE-01", "C-02", "2", "Review"]].map((row) => <div className="preview-table-row" key={row[0]}><span>{row[0]}</span><span>{row[1]}</span><span>{row[2]}</span><span className={row[3] === "Review" ? "preview-status-review" : "preview-status-ok"}>{row[3]}</span></div>)}
                </div><p className="preview-caption">Illustrative sample records · not live business data</p>
              </div>
            </div><div className="preview-floating-note"><span><ShieldCheck size={16} /></span><div><strong>Clearer follow-up</strong><small>Review unmatched entries</small></div></div>
          </div>
        </div>
        <div className="public-hero-bottom"><div className="public-container"><span>One structured place to record and review stock counts</span><ArrowDown size={16} /></div></div>
      </section>

      <Reveal className="public-section public-section-problem"><div className="public-container">
        <div className="public-section-heading"><span className="public-eyebrow">A familiar challenge</span><h2>Inventory visibility shouldn’t depend on scattered spreadsheets.</h2><p>Many audit teams work across several counting sheets and manual checks. Leadgerix brings the core records together for a more consistent review.</p></div>
        <div className="public-card-grid public-problem-grid">{problems.map(([Icon, title, copy], index) => <div key={title} className="public-card public-problem-card" style={{ "--card-delay": `${index * 70}ms` }}><span className="public-icon-box"><Icon size={20} /></span><h3>{title}</h3><p>{copy}</p></div>)}</div>
      </div></Reveal>

      <Reveal className="public-section public-section-workflow"><div className="public-container">
        <div className="public-section-heading public-section-heading-center"><span className="public-eyebrow">A practical workflow</span><h2>One structured place to record and review stock counts.</h2><p>Start with your part master, capture the physical count, then review records and follow up on exceptions.</p></div>
        <div className="public-workflow">{flow.map(([number, title, copy], index) => <div className="public-workflow-step" key={number}><span className="public-step-number">{number}</span>{index < flow.length - 1 && <span className="public-step-connector" />}<h3>{title}</h3><p>{copy}</p></div>)}</div>
      </div></Reveal>

      <Reveal id="features" className="public-section public-section-features"><div className="public-container">
        <div className="public-section-heading"><span className="public-eyebrow">Our software</span><h2>Audit essentials, connected in one workspace.</h2><p>Leadgerix focuses on dependable stock-count workflows and clear records that teams can review together.</p></div>
        <div className="public-card-grid public-feature-grid">{features.map(([Icon, title, copy]) => <div className="public-card public-feature-card" key={title}><span className="public-icon-box"><Icon size={20} /></span><h3>{title}</h3><p>{copy}</p><span className="public-card-arrow"><ArrowUpRight size={17} /></span></div>)}</div>
      </div></Reveal>

      <Reveal className="public-section public-section-value"><div className="public-container public-value-grid"><div><span className="public-eyebrow">Built for thoughtful reviews</span><h2>Better traceability starts with clearer records.</h2><p>Structured entries and indicative part values can help teams understand what was counted, where it was found, and what needs another look.</p><ButtonLink to="/contact?type=demo" onNavigate={onNavigate} variant="outline">Discuss your workflow <ArrowRight size={16} /></ButtonLink></div><div className="public-value-list">{[["01", "Less repetitive handling", "Keep count details together with the relevant part record."], ["02", "Easier review", "Use dashboard and audit-sheet views to examine recorded entries."], ["03", "Better traceability", "Retain quantities, locations, remarks, and who recorded the entry."], ["04", "More informed decisions", "Use indicative values as one input to prioritise follow-up."]].map(([n, title, copy]) => <div key={n}><span>{n}</span><div><h3>{title}</h3><p>{copy}</p></div></div>)}</div></div></Reveal>

      <Reveal className="public-section public-section-start"><div className="public-container">
        <div className="public-section-heading public-section-heading-center"><span className="public-eyebrow">Getting started</span><h2>Build a pilot around your audit process.</h2><p>Discuss the current workflow, prepare suitable data, test a limited process with your team, then review what worked.</p></div>
        <div className="public-start-steps">{[["Discover", "Understand the current counting and review process."], ["Configure", "Prepare the part master and agreed workflow."], ["Pilot", "Try a focused count with the relevant team."], ["Review", "Evaluate records and decide on next steps."]].map(([title, copy], i) => <article key={title}><span>0{i + 1}</span><h3>{title}</h3><p>{copy}</p></article>)}</div>
      </div></Reveal>

      <Reveal className="public-section public-pricing-preview"><div className="public-container">
        <div className="public-pricing-preview-head"><div><span className="public-eyebrow">Plans for different audit teams</span><h2>Start with the capacity that fits.</h2></div><ButtonLink to="/subscriptions" onNavigate={onNavigate} variant="outline">View all plans <ArrowRight size={16} /></ButtonLink></div>
        <div className="public-mini-plans">{SUBSCRIPTION_PLANS.map((plan) => <article className={`public-mini-plan plan-${plan.id}`} key={plan.id}><span>{plan.name}</span>{plan.custom ? <strong>Custom fit</strong> : <><strong>{formatINR(plan.annualPriceINR)}<small> / year</small></strong><small>Up to {plan.listings.toLocaleString("en-IN")} active listings</small></>}</article>)}</div>
      </div></Reveal>

      <Reveal className="public-final-cta"><div className="public-container public-final-cta-inner"><span className="public-eyebrow">A more controlled stock audit</span><h2>See the workflow. Test it with your team. Evaluate the results.</h2><div><ButtonLink to="/contact?type=demo" onNavigate={onNavigate}>Request a demo <ArrowRight size={16} /></ButtonLink><ButtonLink to="/contact" onNavigate={onNavigate} variant="light">Contact us</ButtonLink><ButtonLink to="/login" onNavigate={onNavigate} variant="ghost-light">Login to Leadgerix</ButtonLink></div></div></Reveal>
    </main>
  </>;
}

const requestDefinitions = {
  contact: { title: "Let’s discuss your spare parts audit workflow.", intro: "Tell us what your team is working on, request a demo, or ask about Leadgerix plans.", formTitle: "Send an enquiry", categories: ["General enquiry", "Request a demo", "Subscription plans", "Product information", "Other"], categoryLabel: "What would you like to discuss?", contactNote: "Your request is stored privately for authorised admins to review in the Enquiries dashboard. No automatic email notification or response time is provided. For time-sensitive enquiries, email Leadgerix directly." },
  support: { title: "How can we help?", intro: "Describe the Leadgerix issue you’re experiencing. Include the screen or workflow involved, but avoid sharing passwords or sensitive customer data.", formTitle: "Submit a support request", categories: ["Account & login", "Part master", "Counting & audit records", "Locations", "Permissions", "Other"], categoryLabel: "Issue category", contactNote: "Your request is stored privately for authorised admins to review in the Enquiries dashboard. No response time is promised. For urgent access issues, use the contact details below." },
  complaint: { title: "Share a concern with Leadgerix.", intro: "Use this private form to report a concern about the product or your experience. Only authorised backend operators can access submitted records.", formTitle: "Submit a complaint", categories: ["Product or service", "Privacy", "Billing", "Other"], categoryLabel: "Complaint category", contactNote: "Complaints are private and can be reviewed by authorised admins in the Complaints & feedback dashboard. No automatic email notification or response time is provided. You can also email Leadgerix directly." },
  feedback: { title: "Help us improve Leadgerix.", intro: "Share a product suggestion, usability note, bug report, or general feedback. A rating is optional.", formTitle: "Share feedback", categories: ["General feedback", "Feature suggestion", "Usability feedback", "Bug report", "Other"], categoryLabel: "Feedback type", contactNote: "Feedback is private and can be reviewed by authorised admins in the Complaints & feedback dashboard. No automatic email notification or response time is provided." },
};

function ContactCards() {
  return <div className="public-contact-cards">
    <a className="public-contact-card" href={`mailto:${PUBLIC_INFO.email}`}><span><Mail size={19} /></span><div><small>Email us</small><strong>{PUBLIC_INFO.email}</strong></div><ArrowUpRight size={15} /></a>
    {PUBLIC_INFO.phones.map((phone) => <a className="public-contact-card" href={phone.href} key={phone.href}><span><Phone size={19} /></span><div><small>Call Leadgerix</small><strong>{phone.display}</strong></div><ArrowUpRight size={15} /></a>)}
    <div className="public-contact-card"><span><MapPin size={19} /></span><div><small>Office</small><strong>{PUBLIC_INFO.address}</strong></div></div>
  </div>;
}

function ContactPage({ onNavigate, session, type = "contact" }) {
  const activeType = type;
  const info = requestDefinitions[activeType] ?? requestDefinitions.contact;
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  return <main className="public-page public-contact-page">
    <div className="public-container public-page-hero"><span className="public-eyebrow">Contact Leadgerix</span><h1>{activeType === "contact" ? "Let’s discuss your spare parts audit workflow." : info.title}</h1><p>{info.intro}</p></div>
    <div className="public-container public-contact-layout"><div className="public-contact-aside"><h2>Start a conversation</h2><p>Discuss the current stock-count process, Leadgerix product capabilities, a demo, or subscription requirements.</p><ContactCards /><div className="public-contact-prompt"><span><MessageSquare size={18} /></span><div><strong>Planning a demo?</strong><p>Share your team size and current audit approach so the conversation can focus on your workflow.</p></div></div></div>
      <RequestForm type="contact" definition={requestDefinitions.contact} prefill={session?.name ? { name: session.name } : {}} onSubmitted={() => setHistoryRefreshKey((key) => key + 1)} />
    </div>
    <div className="public-container public-contact-bottom"><span>Looking at plan options?</span><ButtonLink to="/subscriptions" onNavigate={onNavigate} variant="outline">Explore subscription plans <ArrowRight size={16} /></ButtonLink></div>
    <PublicRequestHistory key={session?.id ?? "guest-enquiries"} group="enquiries" title="Enquiry History" session={session} onNavigate={onNavigate} refreshKey={historyRefreshKey} />
  </main>;
}

function RequestForm({ type, definition, prefill = {}, onSubmitted }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [rating, setRating] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    setBusy(true);
    setError("");
    try {
      const saved = await submitPublicRequest({
        type,
        category: values.get("category"),
        name: values.get("name"),
        email: values.get("email"),
        organisation: values.get("organisation") || "",
        phone: values.get("phone") || "",
        subject: values.get("subject"),
        message: values.get("message"),
        relatedReference: values.get("relatedReference") || "",
        satisfaction: rating ? Number(rating) : null,
        website: values.get("website") || "",
      });
      setResult(saved.referenceCode);
      onSubmitted?.();
      form.reset();
      setRating("");
    } catch (submitError) {
      setError(submitError.message || "We couldn’t submit your request. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return <section className="public-request-panel" aria-labelledby={`form-title-${type}`}>
    <div className="public-form-heading"><span className="public-icon-box"><MessageSquare size={19} /></span><div><h2 id={`form-title-${type}`}>{definition.formTitle}</h2><p>Fields marked with * are required.</p></div></div>
    {definition.contactNote && <p className="public-request-note">{definition.contactNote}</p>}
    {result ? <div className="public-form-success" role="status"><span><Check size={21} /></span><div><h3>Your request is saved.</h3><p>Keep this reference code for your records. Leadgerix does not promise a response time.</p><strong>{result}</strong></div><button type="button" className="public-reset-form" onClick={() => setResult(null)}>Send another</button></div> : <form className="public-form" onSubmit={handleSubmit} noValidate>
      <div className="public-form-grid">
        <label>Full name *<input name="name" autoComplete="name" maxLength="120" required defaultValue={prefill.name ?? ""} placeholder="Your name" /></label>
        <label>Business email *<input type="email" name="email" autoComplete="email" maxLength="254" required placeholder="you@dealership.com" /></label>
        <label>Company / dealership<input name="organisation" autoComplete="organization" maxLength="160" placeholder="Organisation name" /></label>
        {type !== "feedback" && <label>Phone number <span className="public-optional">(optional)</span><input type="tel" name="phone" autoComplete="tel" maxLength="40" placeholder="+91" /></label>}
        <label className="public-form-wide">{definition.categoryLabel} *<select name="category" defaultValue={type === "contact" && new URLSearchParams(window.location.search).get("type") === "demo" ? "Request a demo" : ""} required><option value="" disabled>Select an option</option>{definition.categories.map((category) => <option value={category} key={category}>{category}</option>)}</select></label>
        <label className="public-form-wide">Subject *<input name="subject" maxLength="180" required placeholder="A short summary" /></label>
        {type === "complaint" && <label className="public-form-wide">Related reference <span className="public-optional">(optional)</span><input name="relatedReference" maxLength="80" placeholder="Request or account reference, if available" /></label>}
        <label className="public-form-wide">{type === "feedback" ? "Your feedback" : type === "complaint" ? "Describe your concern" : "How can we help?"} *<textarea name="message" rows="5" maxLength="5000" required placeholder="Share the details that will help us understand your request." /></label>
        {type === "feedback" && <fieldset className="public-rating"><legend>Satisfaction rating <span className="public-optional">(optional)</span></legend><div>{[1, 2, 3, 4, 5].map((value) => <label key={value} className={String(value) === rating ? "selected" : ""}><input type="radio" name="satisfaction" value={value} checked={rating === String(value)} onChange={(event) => setRating(event.target.value)} /><span>{value}</span></label>)}</div><small>1 means needs improvement; 5 means excellent.</small></fieldset>}
        <label className="public-honeypot" aria-hidden="true" tabIndex="-1">Leave this field empty<input name="website" autoComplete="off" tabIndex="-1" /></label>
      </div>
      {error && <p className="public-form-error" role="alert">{error}</p>}
      <div className="public-form-submit"><button className="public-button public-button-primary" type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit request"}<ArrowRight size={16} /></button><span>Your request is private. Do not include passwords or payment details.</span></div>
    </form>}
  </section>;
}

const faqs = [
  { topic: "Getting started", title: "What is the recommended audit workflow?", text: "Set up or import the part master, capture physical count entries with a location and optional remarks, then review the audit sheet and search for unmatched part numbers." },
  { topic: "Part master", title: "What information can I keep in the part master?", text: "The current product records a part number, description, unit price, and active status. Administrators can add, edit, deactivate, or import part listings." },
  { topic: "Counting", title: "What does a counting entry include?", text: "A count entry stores the part number, physical quantity, location, remarks, the person who recorded it, and the price used for indicative valuation." },
  { topic: "Review", title: "What does an unmatched part mean?", text: "An unmatched entry uses a part number that is not currently found in the active part master. It can be searched and reviewed for follow-up." },
  { topic: "Roles", title: "Can every account change records?", text: "No. Leadgerix has one company owner account with access across customer organisations. Each customer organisation uses Manager, User, and Viewer roles. Managers can manage their organisation and its inventory; viewers have read-only access. Other actions depend on the role permissions in the app." },
  { topic: "Account & login", title: "I can’t sign in. What should I do?", text: "Check your login ID and password, then contact the Leadgerix team if access still fails. The app uses its existing Leadgerix sign-in flow; this website does not create a separate account." },
  { topic: "Locations", title: "How are stock locations recorded?", text: "A location code is captured with a count entry. The current app derives the location list from saved counting records." },
  { topic: "Plans", title: "How are subscription limits and prices calculated?", text: "Plan limits are shown on the Subscription Plans page. The Custom estimator selects the lowest listed tier that meets every requested account and listing limit; amounts are indicative and applicable taxes may be additional." },
];

function HelpPage({ onNavigate }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return faqs.filter((item) => !needle || `${item.topic} ${item.title} ${item.text}`.toLowerCase().includes(needle));
  }, [query]);
  return <main className="public-page public-help-page">
    <div className="public-container public-page-hero"><span className="public-eyebrow"><LifeBuoy size={14} /> Help centre</span><h1>Clear answers for your audit workflow.</h1><p>Browse practical guidance for the current Leadgerix app. The information below reflects available screens and permissions.</p></div>
    <div className="public-container public-help-search"><Search size={19} /><label htmlFor="help-search" className="sr-only">Search help topics</label><input id="help-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search counting, accounts, parts…" /></div>
    <div className="public-container public-help-layout"><div><span className="public-eyebrow">Frequently asked questions</span><div className="public-faq-list">{filtered.map((item) => <details key={item.title} className="public-faq"><summary><span><small>{item.topic}</small>{item.title}</span><ChevronDown size={18} /></summary><p>{item.text}</p></details>)}{filtered.length === 0 && <div className="public-empty-search"><CircleHelp size={22} /><strong>No matching help topics</strong><p>Try another phrase, or send the Leadgerix team a support request.</p><ButtonLink to="/support" onNavigate={onNavigate} variant="outline">Contact support</ButtonLink></div>}</div></div>
      <aside className="public-help-aside"><span className="public-icon-box"><LifeBuoy size={20} /></span><h2>Need help with your account?</h2><p>Share the affected screen and a short description. Please leave passwords and sensitive customer data out of the request.</p><ButtonLink to="/support" onNavigate={onNavigate}><span>Submit a support request</span><ArrowRight size={16} /></ButtonLink><a href={`mailto:${PUBLIC_INFO.email}`}>Or email {PUBLIC_INFO.email}</a></aside>
    </div>
  </main>;
}

function RequestPage({ type, onNavigate, session }) {
  const definition = requestDefinitions[type];
  const title = type === "support" ? "Help & Support" : type === "complaint" ? "Complaints" : "Feedback";
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  return <main className="public-page public-request-page"><div className="public-container public-page-hero"><span className="public-eyebrow">{title}</span><h1>{definition.title}</h1><p>{definition.intro}</p></div><div className="public-container public-request-layout"><RequestForm type={type} definition={definition} prefill={session?.name ? { name: session.name } : {}} onSubmitted={() => setHistoryRefreshKey((key) => key + 1)} /><aside className="public-request-aside"><h2>{type === "complaint" ? "A private channel" : type === "feedback" ? "What you can share" : "Helpful context"}</h2><p>{type === "complaint" ? "Your submission is private and will not be visible to other users. Do not include payment-card details or passwords." : type === "feedback" ? "Ideas, usability notes, suspected bugs, and general comments all help make product discussions more concrete." : "Include the affected screen, what you expected, what happened, and the approximate time. Avoid passwords and sensitive customer data."}</p><div className="public-request-aside-contact"><strong>Prefer email?</strong><a href={`mailto:${PUBLIC_INFO.email}`}>{PUBLIC_INFO.email}</a>{PUBLIC_INFO.phones.map((phone) => <a key={phone.href} href={phone.href}>{phone.display}</a>)}</div><ButtonLink to="/help" onNavigate={onNavigate} variant="outline">Browse the help centre <ArrowRight size={15} /></ButtonLink></aside></div>{type === "complaint" && <PublicRequestHistory key={session?.id ?? "guest-complaints"} group="complaints" title="Complaint History" session={session} onNavigate={onNavigate} refreshKey={historyRefreshKey} />}</main>;
}

function YearSelector({ years, setYears, id }) {
  return <div className="public-year-selector"><span>Years:</span><div><button type="button" aria-label={`Decrease years for ${id}`} disabled={years <= PLAN_CONFIG.minYears} onClick={() => setYears((value) => Math.max(PLAN_CONFIG.minYears, value - 1))}><ChevronLeft size={17} /></button><output aria-live="polite" aria-label={`${years} years`}>{years}</output><button type="button" aria-label={`Increase years for ${id}`} disabled={years >= PLAN_CONFIG.maxYears} onClick={() => setYears((value) => Math.min(PLAN_CONFIG.maxYears, value + 1))}><ChevronRight size={17} /></button></div></div>;
}

function PlanCard({ plan, onCheckout }) {
  const [years, setYears] = useState(PLAN_CONFIG.minYears);
  const total = calculateTotal(plan.annualPriceINR, years);
  return <article className={`public-plan-card plan-${plan.id}`}>
    <div className="public-plan-top"><span className="public-plan-name">{plan.name}</span><small>ANNUAL SUBSCRIPTION</small></div>
    <p className="public-plan-price">{formatINR(plan.annualPriceINR)}<span> / year</span></p>
    <p className="public-plan-blurb">{plan.id === "silver" ? "For a focused audit team getting started." : plan.id === "gold" ? "For growing teams with more reviewers." : "For larger operations and distributed teams."}</p>
    <ul className="public-plan-limits"><li><Check size={15} /><span><strong>{plan.managers.toLocaleString("en-IN")}</strong> manager accounts</span></li><li><Check size={15} /><span><strong>{plan.users.toLocaleString("en-IN")}</strong> user accounts</span></li><li><Check size={15} /><span><strong>{plan.viewers.toLocaleString("en-IN")}</strong> viewer accounts</span></li><li><Check size={15} /><span><strong>{plan.listings.toLocaleString("en-IN")}</strong> active part listings</span></li></ul>
    <YearSelector years={years} setYears={setYears} id={plan.name} />
    <div className="public-plan-total"><span>{years} {years === 1 ? "year" : "years"} total</span><strong>{formatINR(total)}</strong></div>
    <button type="button" className="public-button public-plan-button" onClick={() => onCheckout(createCheckoutSummary(plan, years))}>Choose {plan.name} <ArrowRight size={16} /></button>
    <small className="public-plan-tax">Applicable taxes may be additional.</small>
  </article>;
}

const customFields = [
  ["managers", "Manager accounts", "Maximum managers requested"],
  ["users", "User accounts", "Maximum users requested"],
  ["viewers", "Viewer accounts", "Maximum viewers requested"],
  ["listings", "Active product-parts listings", "Maximum active listings requested"],
];

function CustomPlanCard({ onNavigate, onCheckout }) {
  const [values, setValues] = useState({ managers: "0", users: "0", viewers: "0", listings: "0" });
  const [years, setYears] = useState(PLAN_CONFIG.minYears);
  const quantities = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === "" ? NaN : Number(value)]));
  const errors = validateCustomQuantities(quantities);
  const tier = Object.keys(errors).length ? null : resolveTier(quantities);
  const overEnterprise = !Object.keys(errors).length && !tier;
  const total = tier ? calculateTotal(tier.annualPriceINR, years) : null;
  return <article className="public-plan-card plan-custom">
    <div className="public-plan-top"><span className="public-plan-name">Custom</span><small>LIVE ESTIMATE</small></div>
    <p className="public-plan-custom-lead">Estimate the plan tier that covers your team and active listing needs.</p>
    <div className="public-custom-fields">{customFields.map(([key, label, description]) => <label key={key} htmlFor={`custom-${key}`}>{label}<input id={`custom-${key}`} type="number" min="0" step="1" inputMode="numeric" aria-describedby={`custom-hint-${key}${errors[key] ? ` custom-error-${key}` : ""}`} aria-invalid={Boolean(errors[key])} value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} /><small id={`custom-hint-${key}`}>{description}</small>{errors[key] && <span id={`custom-error-${key}`} className="public-field-error">{errors[key]}</span>}</label>)}</div>
    <div className="public-custom-result" aria-live="polite" aria-atomic="true">
      {overEnterprise ? <><strong>Your requirements exceed Platinum.</strong><p>Please contact sales to discuss your requirements.</p><ButtonLink to="/contact?type=demo" onNavigate={onNavigate} variant="outline">Contact sales <ArrowRight size={15} /></ButtonLink></> : tier ? <><span>Applicable tier</span><strong>{tier.name} · {formatINR(tier.annualPriceINR)} / year</strong><ul>{customFields.map(([key, label]) => <li key={key}>{Number.isFinite(quantities[key]) ? quantities[key].toLocaleString("en-IN") : "—"} requested / {tier[key].toLocaleString("en-IN")} {label.toLowerCase()}</li>)}</ul></> : <><strong>Enter whole numbers of zero or more.</strong><p>Pricing updates when all values are valid.</p></>}
    </div>
    <YearSelector years={years} setYears={setYears} id="Custom" />
    <div className="public-plan-total"><span>{tier ? `${years} ${years === 1 ? "year" : "years"} total` : "Estimate"}</span><strong>{tier ? formatINR(total) : overEnterprise ? "Contact sales" : "—"}</strong></div>
    <button type="button" className="public-button public-plan-button" disabled={!tier || Boolean(Object.keys(errors).length)} onClick={() => tier && onCheckout(createCheckoutSummary(tier, years))}>Choose Custom <ArrowRight size={16} /></button>
    <small className="public-plan-tax">No per-account or per-listing rates. Applicable taxes may be additional.</small>
  </article>;
}

function CheckoutDialog({ summary, onClose }) {
  const closeButton = useRef(null);
  useEffect(() => {
    if (!summary) return undefined;
    const previousFocus = document.activeElement;
    closeButton.current?.focus();
    const manageDialogKeys = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab") return;
      const focusable = Array.from(document.querySelectorAll(".public-checkout-dialog button:not(:disabled), .public-checkout-dialog a[href], .public-checkout-dialog input:not(:disabled)"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", manageDialogKeys);
    return () => {
      window.removeEventListener("keydown", manageDialogKeys);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [summary, onClose]);
  if (!summary) return null;
  return <div className="public-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="public-checkout-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
    <button ref={closeButton} type="button" className="public-dialog-close" aria-label="Close dialog" onClick={onClose}><X size={19} /></button><span className="public-icon-box"><ShieldCheck size={20} /></span><span className="public-eyebrow">Payment integration coming soon</span><h2 id="checkout-title">Your plan estimate</h2><p>Payment and subscription activation are not available in this version.</p><dl><div><dt>Selected plan</dt><dd>{summary.planName}</dd></div><div><dt>Duration</dt><dd>{summary.years} {summary.years === 1 ? "year" : "years"}</dd></div><div><dt>Per year</dt><dd>{formatINR(summary.annualPriceINR)}</dd></div><div className="public-dialog-total"><dt>Estimated total</dt><dd>{formatINR(summary.totalINR)}</dd></div></dl><button className="public-button public-button-primary" onClick={onClose}>Back to plans</button>
  </section></div>;
}

function PlansPage({ onNavigate }) {
  const [checkout, setCheckout] = useState(null);
  return <main className="public-page public-plans-page"><div className="public-container public-page-hero"><span className="public-eyebrow">Leadgerix subscriptions</span><h1>Choose the right plan for your audit team.</h1><p>Compare account and active listing limits, then estimate an annual subscription for your chosen duration.</p></div>
    <div className="public-container public-plan-grid">{PLAN_CONFIG.tiers.map((plan) => <PlanCard key={plan.id} plan={plan} onCheckout={setCheckout} />)}<CustomPlanCard onNavigate={onNavigate} onCheckout={setCheckout} /></div>
    <div className="public-container public-plan-notes"><div><h2>How to read plan limits</h2><p>Limits are maximum account quantities and active part listings for a subscription. Viewer accounts have explicit limits; Silver includes zero viewers. Multi-year totals are calculated at the annual price with no discount applied.</p><small>Displayed prices are in Indian rupees. Applicable taxes may be additional. Final terms should be confirmed with Leadgerix.</small></div><aside><span className="public-icon-box"><MessageSquare size={19} /></span><h3>Need a larger setup?</h3><p>Requirements above Platinum are handled through a sales conversation.</p><ButtonLink to="/contact" onNavigate={onNavigate} variant="outline">Contact sales <ArrowRight size={15} /></ButtonLink></aside></div>
    <CheckoutDialog summary={checkout} onClose={() => setCheckout(null)} />
  </main>;
}

function NotFoundPage({ session, sessionLoading, sessionError, onRetrySession, onNavigate }) {
  const goBack = () => {
    if (window.history.length > 1) window.history.back();
    else onNavigate("/");
  };

  return <main className="public-page public-not-found-page">
    <section className="public-container public-not-found" aria-labelledby="not-found-title">
      <span className="public-eyebrow">404 · Leadgerix</span>
      <h1 id="not-found-title">Page not found</h1>
      <p>The page may have moved, or the URL may be incorrect. Check the address or choose one of these options.</p>
      {sessionLoading && <p className="public-not-found-session" role="status">Checking your saved session…</p>}
      {sessionError && <p className="public-not-found-session" role="alert">We couldn't check your saved session. Retry to see the right account options.</p>}
      <div className="public-not-found-actions">
        <A to="/" onNavigate={onNavigate} className="public-button public-button-primary">Go to Home <ArrowRight size={16} /></A>
        {!sessionLoading && !sessionError && (session
          ? <A to={roleDashboardPath(session)} onNavigate={onNavigate} className="public-button public-button-outline">Go to Dashboard <ArrowUpRight size={16} /></A>
          : <A to="/login" onNavigate={onNavigate} className="public-button public-button-outline">Sign In <ArrowUpRight size={16} /></A>)}
        {sessionError && <button type="button" className="public-button public-button-outline" onClick={onRetrySession}>Retry session check</button>}
        <button type="button" className="public-not-found-back" onClick={goBack}><ChevronLeft size={15} /> Go back</button>
      </div>
    </section>
  </main>;
}

export default function PublicSite({ path, session, sessionLoading = false, sessionError = "", onRetrySession, onNavigate, themeName = "LIGHT", setThemeName = () => {} }) {
  const route = path.replace(/\/+$/, "") || "/";
  let page;
  if (route === "/" || route === "/features") page = <HomePage onNavigate={onNavigate} />;
  else if (route === "/contact") page = <ContactPage onNavigate={onNavigate} session={session} />;
  else if (route === "/subscriptions") page = <PlansPage onNavigate={onNavigate} />;
  else if (route === "/help") page = <HelpPage onNavigate={onNavigate} />;
  else if (route === "/support" || route === "/complaints" || route === "/feedback") page = <RequestPage type={{ "/support": "support", "/complaints": "complaint", "/feedback": "feedback" }[route]} onNavigate={onNavigate} session={session} />;
  else page = <NotFoundPage session={session} sessionLoading={sessionLoading} sessionError={sessionError} onRetrySession={onRetrySession} onNavigate={onNavigate} />;
  return <div className={`public-site${themeName === "DARK" ? " dark" : ""}`}><PublicNav path={route} session={session} sessionLoading={sessionLoading} sessionError={sessionError} onRetrySession={onRetrySession} onNavigate={onNavigate} themeName={themeName} setThemeName={setThemeName} />{page}<PublicFooter onNavigate={onNavigate} /></div>;
}
