-- Migration 0002: Update the 8 synthetic staging test tenants with industry-specific configurations.
-- Preserves prod-realty-0696 (biz_d907a6694e9a4672) and prod-dental-0696 (biz_ca509505dd43415f) untouched.
-- Backup captured prior to generation in backups/staging_8_synthetic_backup.json.

-- prod-automotive-0696 -> Velocity Exotic Motors (automotive)
UPDATE business_configs SET
  tagline = 'Curated Exotic & Collector Vehicle Showroom',
  description = 'Velocity Exotic Motors specializes in certified pre-owned supercars, luxury grand tourers, bespoke financing, and concierge nationwide enclosed delivery.',
  website_url = 'https://velocitymotors.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/velocity-viewing',
  human_email = 'concierge@velocitymotors.example.com',
  human_phone = '+1 (555) 019-2834',
  whatsapp_number = '+15550192834',
  whatsapp_support_url = 'https://wa.me/15550192834',
  welcome_json = '{"defaultMessage":"Welcome to Velocity Exotic Motors! Are you looking to browse our exotic inventory, arrange a private viewing, or discuss a trade-in?","campaignWelcome":{"whatsapp":"Welcome to Velocity Exotic Motors! Are you looking to browse our exotic inventory, arrange a private viewing, or discuss a trade-in?"}}',
  tiers_json = '[{"id":"auto_viewing","name":"Private Showroom Viewing","priceMonthly":0,"priceAnnual":0,"description":"Complimentary 1-on-1 showroom appointment and full Carfax/PPI dossier review.","targetAudience":"Qualified collectors and enthusiasts","features":["150-point inspection report","Paint-meter & service records","Private specialist walkthrough"],"conversationsPerMonth":2000},{"id":"auto_tourer","name":"Luxury Grand Tourer Concierge","priceMonthly":1950,"priceAnnual":23400,"description":"Illustrative lease/finance guidance on $120k–$200k certified luxury coupes.","targetAudience":"Executive daily luxury drivers","isPopular":true,"features":["Custom finance & lease structuring","Trade-in appraisal","Enclosed transport available"],"conversationsPerMonth":2000},{"id":"auto_supercar","name":"Collector Supercar Acquisition","priceMonthly":3900,"priceAnnual":46800,"description":"Bespoke sourcing and acquisition for $250k+ limited-production exotic vehicles.","targetAudience":"Private collectors","features":["Off-market sourcing","Track & ceramic protection prep","White-glove enclosed delivery"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":0,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"How do I schedule a viewing or concierge consultation?","answer":"You can book a Private Showroom Viewing online via our calendar link or call our specialist team at +1 (555) 019-2834 to inspect service records and arrange a showing.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"auto_viewing","label":"Private Showroom Viewing","recommendedTierId":"auto_viewing"},{"id":"auto_tourer","label":"Luxury Grand Tourer Concierge","recommendedTierId":"auto_tourer"},{"id":"auto_supercar","label":"Collector Supercar Acquisition","recommendedTierId":"auto_supercar"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Vehicle history","keywords":["inspection","history","carfax","warranty"],"talkingPoints":["Every vehicle undergoes a documented 150-point mechanical and paint-depth inspection before entering our showroom."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_5339bc989cec42e1';

-- prod-ecommerce-0696 -> Lumina Fine Jewelry (ecommerce)
UPDATE business_configs SET
  tagline = 'GIA-Certified Diamonds & Bespoke Fine Jewelry',
  description = 'Lumina Fine Jewelry crafts ethically sourced, GIA-certified diamond engagement rings, heirloom necklaces, and custom fine jewelry with insured delivery.',
  website_url = 'https://luminajewelry.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/lumina-consult',
  human_email = 'atelier@luminajewelry.example.com',
  human_phone = '+1 (555) 622-8811',
  whatsapp_number = '+15556228811',
  whatsapp_support_url = 'https://wa.me/15556228811',
  welcome_json = '{"defaultMessage":"Welcome to Lumina Fine Jewelry! Are you exploring engagement rings, GIA-certified diamonds, or bespoke jewelry design?","campaignWelcome":{"whatsapp":"Welcome to Lumina Fine Jewelry! Are you exploring engagement rings, GIA-certified diamonds, or bespoke jewelry design?"}}',
  tiers_json = '[{"id":"jewelry_signature","name":"Signature Fine Collection","priceMonthly":850,"priceAnnual":850,"description":"18k gold bracelets, diamond studs, and everyday heirloom pieces (illustrative starting price).","targetAudience":"Gift buyers and fine jewelry collectors","features":["18k solid gold & platinum","Conflict-free certified stones","30-day complimentary returns"],"conversationsPerMonth":2000},{"id":"jewelry_bridal","name":"GIA Bridal & Engagement Rings","priceMonthly":3200,"priceAnnual":3200,"description":"Hand-selected GIA-certified center diamonds set in custom platinum or gold.","targetAudience":"Couples shopping for engagement & wedding bands","isPopular":true,"features":["Official GIA certificate","Complimentary 1st resizing","Lifetime prong & polish care"],"conversationsPerMonth":2000},{"id":"jewelry_bespoke","name":"Bespoke Atelier Commission","priceMonthly":7500,"priceAnnual":7500,"description":"Private gemologist sourcing, 3D CAD rendering, and one-of-a-kind hand fabrication.","targetAudience":"Custom heirloom commissions","features":["Dedicated GIA gemologist","3D wax & CAD preview","Insured armored courier delivery"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":30,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"What is your return policy or certification for diamonds?","answer":"Every engagement diamond includes an independent GIA grading certificate, lifetime cleaning/inspection, and a 30-day insured return or exchange policy on non-engraved stock pieces.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"jewelry_signature","label":"Signature Fine Collection","recommendedTierId":"jewelry_signature"},{"id":"jewelry_bridal","label":"GIA Bridal & Engagement Rings","recommendedTierId":"jewelry_bridal"},{"id":"jewelry_bespoke","label":"Bespoke Atelier Commission","recommendedTierId":"jewelry_bespoke"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Sizing & authenticity","keywords":["size","gia","certificate","return"],"talkingPoints":["All center diamonds include verifiable GIA dossiers, and we provide one complimentary ring resizing within 60 days."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_c6dc0d6665f64d64';

-- prod-finance-0696 -> Vanguard Wealth Advisors (finance)
UPDATE business_configs SET
  tagline = 'Fiduciary Wealth Management & Tax-Optimized Portfolios',
  description = 'Vanguard Wealth Advisors offers fee-only fiduciary financial planning, diversified tax-loss-harvested portfolios, and multi-generational estate strategies.',
  website_url = 'https://vanguardwealth.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/vanguard-review',
  human_email = 'advisory@vanguardwealth.example.com',
  human_phone = '+1 (555) 733-4100',
  whatsapp_number = '+15557334100',
  whatsapp_support_url = 'https://wa.me/15557334100',
  welcome_json = '{"defaultMessage":"Welcome to Vanguard Wealth Advisors. Are you exploring fiduciary portfolio management, retirement planning, or tax-efficient wealth strategies?","campaignWelcome":{"whatsapp":"Welcome to Vanguard Wealth Advisors. Are you exploring fiduciary portfolio management, retirement planning, or tax-efficient wealth strategies?"}}',
  tiers_json = '[{"id":"finance_core","name":"Core Fiduciary Advisory ($100k+ Portfolio)","priceMonthly":150,"priceAnnual":1800,"description":"Diversified ETF allocation, annual rebalancing, and retirement projection plan (illustrative fee).","targetAudience":"Professionals building long-term wealth ($100k+ investable assets)","features":["Fee-only fiduciary standard","Automated tax-loss harvesting","Semi-annual advisor review"],"conversationsPerMonth":2000},{"id":"finance_private","name":"Private Wealth Management ($500k+ Portfolio)","priceMonthly":450,"priceAnnual":5400,"description":"Dedicated CFP advisor, equity compensation planning, and custom municipal bond ladders.","targetAudience":"Executives & business owners ($500k+)","isPopular":true,"features":["Dedicated CFP advisor","RSU/ISO tax strategy","Quarterly portfolio & CPA coordination"],"conversationsPerMonth":2000},{"id":"finance_family","name":"Family Office & Estate ($2M+ Portfolio)","priceMonthly":1200,"priceAnnual":14400,"description":"Trust & estate coordination, philanthropic donor-advised funds, and multi-entity reporting.","targetAudience":"High-net-worth families ($2M+)","features":["Estate & trust coordination","Direct indexing","Private tax & legal liaison"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":0,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"What minimum portfolio or advisory tiers do you have?","answer":"Our Core Fiduciary tier starts at $100,000 in investable assets, Private Wealth serves $500,000+ portfolios, and Family Office supports $2M+ households. We are fee-only fiduciaries.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"finance_core","label":"Core Fiduciary Advisory ($100k+ Portfolio)","recommendedTierId":"finance_core"},{"id":"finance_private","label":"Private Wealth Management ($500k+ Portfolio)","recommendedTierId":"finance_private"},{"id":"finance_family","label":"Family Office & Estate ($2M+ Portfolio)","recommendedTierId":"finance_family"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Commissions & hidden fees","keywords":["fee","commission","fiduciary","hidden"],"talkingPoints":["We operate strictly on a fee-only fiduciary model with zero product commissions or lock-up penalties."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_e437b2bfa06a488c';

-- prod-fitness-0696 -> Pulse Fitness & Spa (fitness)
UPDATE business_configs SET
  tagline = 'Performance Training, Group Classes & Recovery Spa',
  description = 'Pulse Fitness & Spa combines Olympic-grade strength equipment, small-group conditioning classes, certified personal training, and infrared sauna/cold-plunge recovery.',
  website_url = 'https://pulsefitness.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/pulse-tour',
  human_email = 'concierge@pulsefitness.example.com',
  human_phone = '+1 (555) 512-3344',
  whatsapp_number = '+15555123344',
  whatsapp_support_url = 'https://wa.me/15555123344',
  welcome_json = '{"defaultMessage":"Welcome to Pulse Fitness & Spa! Are you interested in club memberships, personal training, or our recovery spa?","campaignWelcome":{"whatsapp":"Welcome to Pulse Fitness & Spa! Are you interested in club memberships, personal training, or our recovery spa?"}}',
  tiers_json = '[{"id":"fitness_core","name":"All-Access Club Membership","priceMonthly":129,"priceAnnual":1290,"description":"Unlimited gym floor access, locker rooms, and daily studio conditioning classes.","targetAudience":"Individuals seeking daily training access","features":["Full strength & cardio floor","Unlimited group classes","Complimentary fitness baseline"],"conversationsPerMonth":2000},{"id":"fitness_spa","name":"Performance + Recovery Spa","priceMonthly":219,"priceAnnual":2190,"description":"Full club access plus unlimited infrared sauna, cold plunge, and Normatec recovery.","targetAudience":"Athletes & wellness-focused members","isPopular":true,"features":["Infrared sauna & cold plunge","2x monthly InBody scans","Priority class booking"],"conversationsPerMonth":2000},{"id":"fitness_pt","name":"Executive 1-on-1 Coaching","priceMonthly":549,"priceAnnual":5490,"description":"Includes 8 private personal training sessions/month, custom nutrition, and spa access.","targetAudience":"Members wanting dedicated coaching","features":["8 private PT sessions/month","Custom nutrition roadmap","Full Recovery Spa access"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":7,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"Do you include personal training or recovery spa access?","answer":"Yes! Our Performance + Recovery Spa tier ($219/mo illustrative) includes unlimited infrared sauna and cold plunge, and Executive Coaching ($549/mo) includes 8 private personal training sessions per month.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"fitness_core","label":"All-Access Club Membership","recommendedTierId":"fitness_core"},{"id":"fitness_spa","label":"Performance + Recovery Spa","recommendedTierId":"fitness_spa"},{"id":"fitness_pt","label":"Executive 1-on-1 Coaching","recommendedTierId":"fitness_pt"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Long-term contracts","keywords":["contract","cancel","commitment"],"talkingPoints":["Memberships are month-to-month with a 7-day trial guarantee and no annual lock-in required."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_cf1ff7cb99184620';

-- prod-hospitality-0696 -> Serenity Boutique Hotel (hospitality)
UPDATE business_configs SET
  tagline = 'Coastal Luxury Suites, Wellness Retreats & Private Dining',
  description = 'Serenity Boutique Hotel offers 42 ocean-view suites, farm-to-table dining, a thermal spa sanctuary, and intimate executive or wedding buyouts.',
  website_url = 'https://serenityhotel.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/serenity-concierge',
  human_email = 'reservations@serenityhotel.example.com',
  human_phone = '+1 (555) 844-5500',
  whatsapp_number = '+15558445500',
  whatsapp_support_url = 'https://wa.me/15558445500',
  welcome_json = '{"defaultMessage":"Welcome to Serenity Boutique Hotel! Are you checking suite availability, wellness retreat packages, or private event dates?","campaignWelcome":{"whatsapp":"Welcome to Serenity Boutique Hotel! Are you checking suite availability, wellness retreat packages, or private event dates?"}}',
  tiers_json = '[{"id":"hotel_deluxe","name":"Garden & Courtyard King Suite","priceMonthly":320,"priceAnnual":320,"description":"Illustrative nightly rate: 480 sq ft king suite with private terrace and artisan breakfast.","targetAudience":"Weekend couples and solo travelers","features":["Artisan breakfast for two","Complimentary thermal spa access","48-hour flexible cancellation"],"conversationsPerMonth":2000},{"id":"hotel_ocean","name":"Oceanfront Wellness Retreat Package","priceMonthly":540,"priceAnnual":540,"description":"Illustrative nightly rate: Panoramic ocean suite plus daily 60-min spa treatment & sunset dining.","targetAudience":"Wellness and anniversary guests","isPopular":true,"features":["Panoramic oceanfront balcony","Daily 60-min massage credit","Priority late checkout"],"conversationsPerMonth":2000},{"id":"hotel_buyout","name":"Private Villa & Executive Retreat","priceMonthly":2400,"priceAnnual":2400,"description":"Illustrative nightly rate: Multi-suite private wing with boardroom, private chef, and concierge.","targetAudience":"Executive offsites and intimate celebrations","features":["Dedicated event concierge","Custom farm-to-table menu","Private airport transfers"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":0,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"How do I check availability or book a stay?","answer":"Share your preferred check-in/check-out dates and guest count here, or use our concierge booking link to reserve with 48-hour flexible cancellation.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"hotel_deluxe","label":"Garden & Courtyard King Suite","recommendedTierId":"hotel_deluxe"},{"id":"hotel_ocean","label":"Oceanfront Wellness Retreat Package","recommendedTierId":"hotel_ocean"},{"id":"hotel_buyout","label":"Private Villa & Executive Retreat","recommendedTierId":"hotel_buyout"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Cancellation flexibility","keywords":["cancel","refund","reschedule"],"talkingPoints":["Standard suite reservations include complimentary date changes or cancellation up to 48 hours prior to arrival."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_1e9ee0a81420425f';

-- prod-legal-0696 -> Ironclad Legal Defense (legal)
UPDATE business_configs SET
  tagline = 'Corporate Counsel, IP Protection & Commercial Litigation',
  description = 'Ironclad Legal Defense provides businesses with dedicated corporate counsel, commercial contract review, trademark/IP defense, and dispute resolution.',
  website_url = 'https://ironcladlegal.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/ironclad-intake',
  human_email = 'intake@ironcladlegal.example.com',
  human_phone = '+1 (555) 412-9090',
  whatsapp_number = '+15554129090',
  whatsapp_support_url = 'https://wa.me/15554129090',
  welcome_json = '{"defaultMessage":"Welcome to Ironclad Legal Defense. Are you seeking corporate counsel, contract review, or commercial litigation representation?","campaignWelcome":{"whatsapp":"Welcome to Ironclad Legal Defense. Are you seeking corporate counsel, contract review, or commercial litigation representation?"}}',
  tiers_json = '[{"id":"legal_consult","name":"Initial Case & Risk Assessment","priceMonthly":350,"priceAnnual":350,"description":"One-time 60-minute attorney consultation and written conflict/risk brief (illustrative fee).","targetAudience":"Founders and executives evaluating a legal matter","features":["60-min senior attorney review","Confidential conflict check","Clear scope & fee estimate"],"conversationsPerMonth":2000},{"id":"legal_retainer","name":"Fractional General Counsel Retainer","priceMonthly":2500,"priceAnnual":28000,"description":"Ongoing commercial contract drafting, employment compliance, and IP filings.","targetAudience":"Growing companies without full-time GC","isPopular":true,"features":["Up to 15 attorney hours/month","48-hour contract turnaround","Trademark & NDA management"],"conversationsPerMonth":2000},{"id":"legal_litigation","name":"Commercial Litigation Defense","priceMonthly":6500,"priceAnnual":78000,"description":"Dedicated trial-ready litigation team for complex commercial disputes.","targetAudience":"Enterprises facing active disputes","features":["Partner-led litigation strategy","Discovery & motion practice","Mediation & trial representation"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":0,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"How do consultations and retainer fees work?","answer":"We start with a confidential conflict check and Initial Case Assessment ($350 illustrative fee), then provide a transparent flat-rate or monthly retainer proposal with no hidden billing.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"legal_consult","label":"Initial Case & Risk Assessment","recommendedTierId":"legal_consult"},{"id":"legal_retainer","label":"Fractional General Counsel Retainer","recommendedTierId":"legal_retainer"},{"id":"legal_litigation","label":"Commercial Litigation Defense","recommendedTierId":"legal_litigation"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Attorney-client privilege","keywords":["confidential","privilege","privacy"],"talkingPoints":["Initial intake details remain strictly confidential; formal representation begins once our conflict check clears and an engagement letter is signed."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_91f0c671d0594004';

-- prod-saas-0696 -> NovaFlow SaaS Platform (saas)
UPDATE business_configs SET
  tagline = 'Enterprise Workflow Automation & API Orchestration',
  description = 'NovaFlow SaaS Platform helps engineering and operations teams automate multi-step cloud workflows, webhooks, and data pipelines with SOC2 Type II security.',
  website_url = 'https://novaflow.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/novaflow-demo',
  human_email = 'solutions@novaflow.example.com',
  human_phone = '+1 (555) 210-4400',
  whatsapp_number = '+15552104400',
  whatsapp_support_url = 'https://wa.me/15552104400',
  welcome_json = '{"defaultMessage":"Welcome to NovaFlow SaaS Platform! Are you exploring workflow automation, API orchestration, or our Enterprise SLA plans?","campaignWelcome":{"whatsapp":"Welcome to NovaFlow SaaS Platform! Are you exploring workflow automation, API orchestration, or our Enterprise SLA plans?"}}',
  tiers_json = '[{"id":"saas_starter","name":"Team Cloud","priceMonthly":199,"priceAnnual":1990,"description":"Up to 50,000 workflow runs/month, REST/webhook triggers, and Slack alerts.","targetAudience":"Growing SaaS & engineering teams","features":["50,000 runs/month","10 team seats","Standard email support"],"conversationsPerMonth":2000},{"id":"saas_growth","name":"Business Scale","priceMonthly":599,"priceAnnual":5990,"description":"Up to 500,000 runs/month, SSO/SAML, audit logs, and priority API routing.","targetAudience":"Mid-market product & ops orgs","isPopular":true,"features":["500,000 runs/month","SSO/SAML & RBAC","99.9% uptime SLA"],"conversationsPerMonth":2000},{"id":"saas_enterprise","name":"Enterprise Dedicated","priceMonthly":1800,"priceAnnual":18000,"description":"Dedicated single-tenant cluster, 99.99% SLA, custom VPC peering, and TAM.","targetAudience":"Regulated enterprises","features":["99.99% uptime SLA","SOC2 & HIPAA BAA","24/7 dedicated solutions engineer"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":14,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"What uptime SLA and security compliance do you offer?","answer":"NovaFlow offers a 99.9% uptime SLA on Business Scale and 99.99% on Enterprise Dedicated, with SOC2 Type II compliance and SAML SSO.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"saas_starter","label":"Team Cloud","recommendedTierId":"saas_starter"},{"id":"saas_growth","label":"Business Scale","recommendedTierId":"saas_growth"},{"id":"saas_enterprise","label":"Enterprise Dedicated","recommendedTierId":"saas_enterprise"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Migration effort","keywords":["migrate","complex","setup","integration"],"talkingPoints":["NovaFlow imports existing OpenAPI schemas and webhook endpoints in minutes with zero downtime."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_a1e6f224f65749ed';

-- prod-solar-0696 -> Helios Solar Energy (solar)
UPDATE business_configs SET
  tagline = 'High-Efficiency Rooftop Solar & Home Battery Storage',
  description = 'Helios Solar Energy designs and installs Tier-1 monocrystalline solar arrays, smart inverters, and home battery backup systems with a 25-year performance warranty.',
  website_url = 'https://heliossolar.example.com',
  booking_url = 'https://calendar.google.com/calendar/appointments/schedules/helios-site-survey',
  human_email = 'energy@heliossolar.example.com',
  human_phone = '+1 (555) 310-7788',
  whatsapp_number = '+15553107788',
  whatsapp_support_url = 'https://wa.me/15553107788',
  welcome_json = '{"defaultMessage":"Welcome to Helios Solar Energy! Looking for residential rooftop solar, battery backup storage, or a commercial roof assessment?","campaignWelcome":{"whatsapp":"Welcome to Helios Solar Energy! Looking for residential rooftop solar, battery backup storage, or a commercial roof assessment?"}}',
  tiers_json = '[{"id":"solar_essential","name":"Home Solar 6kW Package","priceMonthly":149,"priceAnnual":1788,"description":"6kW Tier-1 solar array designed for average 2-3 bedroom homes (illustrative financing).","targetAudience":"Homeowners reducing monthly utility bills","features":["15 high-efficiency panels","25-year panel output warranty","Permitting & utility interconnection"],"conversationsPerMonth":2000},{"id":"solar_battery","name":"Solar + 13.5kWh Battery Backup","priceMonthly":249,"priceAnnual":2988,"description":"8.4kW solar system paired with 13.5kWh lithium battery for outage protection.","targetAudience":"Homeowners seeking blackout resilience","isPopular":true,"features":["8.4kW array + 13.5kWh battery","25-year panel & 10-year battery warranty","Mobile energy monitoring"],"conversationsPerMonth":2000},{"id":"solar_commercial","name":"Commercial Microgrid","priceMonthly":890,"priceAnnual":10680,"description":"Custom 50kW+ commercial rooftop or carport installation with demand-charge management.","targetAudience":"Warehouses, offices, and retail centers","features":["Custom engineering stamp","25-year performance guarantee","Dedicated commercial project manager"],"conversationsPerMonth":2000}]',
  policies_json = '{"trialPeriodDays":14,"moneyBackGuaranteeDays":30,"setupFee":0,"cancellationPolicy":"Flexible cancellation policy; see service agreement for terms.","dataPrivacyStatement":"Customer inquiries are confidential and never shared without explicit consent."}',
  faqs_json = '[{"question":"What warranty and savings options come with your solar installations?","answer":"All Helios Solar Energy installations include a 25-year panel performance warranty, 10-year workmanship and battery coverage, and a free roof shade assessment to estimate utility savings.","category":"general"}]',
  qualification_json = '{"budgetRanges":[{"id":"standard","label":"Standard Budget","min":0,"max":5000,"score":20},{"id":"premium","label":"Premium / Enterprise Budget","min":5000,"max":100000,"score":35}],"urgencyLevels":[{"id":"immediate","label":"Immediate (This Month)","score":30},{"id":"exploring","label":"Exploring Options","score":15}],"needsCategories":[{"id":"solar_essential","label":"Home Solar 6kW Package","recommendedTierId":"solar_essential"},{"id":"solar_battery","label":"Solar + 13.5kWh Battery Backup","recommendedTierId":"solar_battery"},{"id":"solar_commercial","label":"Commercial Microgrid","recommendedTierId":"solar_commercial"}],"minScoreToQualify":50}',
  objections_json = '[{"topic":"Roof condition","keywords":["roof","shade","cloudy","winter"],"talkingPoints":["We perform a satellite and on-site structural roof audit before installation to verify sun exposure and roof readiness."]}]',
  updated_at = '2026-11-28T07:51:41.157Z'
WHERE business_id = 'biz_418b93b92a6243e7';
