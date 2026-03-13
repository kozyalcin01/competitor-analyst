document.addEventListener('DOMContentLoaded', () => {
    // ─── Sağlayıcı Yapılandırmaları ─────────────────
    const PROVIDERS = {
        openai: {
            endpoint: 'https://api.openai.com/v1/chat/completions',
            model: 'gpt-4o',
            buildHeaders: (key) => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }),
            buildBody: (model, prompt) => ({
                model,
                messages: [{ role: 'user', content: prompt }],
                response_format: { type: "json_object" }
            }),
            parseResponse: (data) => data.choices[0].message.content
        },
        anthropic: {
            endpoint: 'https://api.anthropic.com/v1/messages',
            model: 'claude-sonnet-4-5-20250929',
            buildHeaders: (key) => ({
                'Content-Type': 'application/json',
                'x-api-key': key,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
            }),
            buildBody: (model, prompt) => ({
                model,
                max_tokens: 4096,
                messages: [{ role: 'user', content: prompt }]
            }),
            parseResponse: (data) => data.content[0].text
        },
        google: {
            endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
            model: 'gemini-2.0-flash',
            buildHeaders: () => ({ 'Content-Type': 'application/json' }),
            buildBody: (model, prompt) => ({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: "application/json" }
            }),
            parseResponse: (data) => data.candidates[0].content.parts[0].text,
            buildUrl: (endpoint, model, key) => endpoint.replace('{model}', model) + `?key=${key}`
        },
        custom: {
            endpoint: '',
            model: 'gpt-4o',
            buildHeaders: (key) => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }),
            buildBody: (model, prompt) => ({
                model,
                messages: [{ role: 'user', content: prompt }],
                response_format: { type: "json_object" }
            }),
            parseResponse: (data) => data.choices[0].message.content
        }
    };

    // ─── CORS Proxy Listesi (çalışan, test edilmiş) ──
    const CORS_PROXIES = [
        (url) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
        (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
        (url) => `https://corsproxy.io/?${encodeURIComponent(url)}`
    ];

    // ─── Durum Yönetimi ─────────────────────────────
    const state = {
        currentView: 'home',
        config: JSON.parse(localStorage.getItem('nex_analytix_config')) || {
            provider: 'openai',
            endpoint: PROVIDERS.openai.endpoint,
            apiKey: '',
            model: 'gpt-4o'
        },
        analysis: null,
        roadmap: null,
        isAnalyzing: false,
        history: JSON.parse(localStorage.getItem('nex_analytix_history')) || []
    };

    // ─── Arayüz Elemanları ──────────────────────────
    const views = document.querySelectorAll('.view');
    const navBtns = document.querySelectorAll('.nav-btn');
    const startBtn = document.getElementById('start-analysis');
    const saveBtn = document.getElementById('save-settings');
    const resultsContainer = document.getElementById('dashboard-results');
    const toast = document.getElementById('toast');
    const competitorCount = document.getElementById('competitor-count');
    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const providerSelect = document.getElementById('ai-provider');
    const customEndpointGroup = document.getElementById('custom-endpoint-group');
    const modelInput = document.getElementById('model-name');

    // ─── Navigasyon ─────────────────────────────────
    function switchView(viewId) {
        state.currentView = viewId;
        views.forEach(v => v.classList.remove('active'));
        navBtns.forEach(b => b.classList.toggle('active', b.dataset.view === viewId));
        document.getElementById(`view-${viewId}`).classList.add('active');
        if (viewId === 'dashboard' && !state.analysis) renderEmptyDashboard();
        if (viewId === 'history') renderHistory();
        document.querySelector('.nav-links').classList.remove('open');
    }

    navBtns.forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    mobileMenuToggle.addEventListener('click', () => {
        document.querySelector('.nav-links').classList.toggle('open');
    });

    // ─── Rakip Sayacı ───────────────────────────────
    document.getElementById('competitor-urls').addEventListener('input', (e) => {
        const urls = e.target.value.split(/\s+/).filter(u => u.trim());
        competitorCount.textContent = `${urls.length} eklendi`;
        competitorCount.style.color = urls.length > 5 ? '#f87171' : '';
    });

    // ─── Sağlayıcı Seçimi ───────────────────────────
    providerSelect.addEventListener('change', (e) => {
        const provider = e.target.value;
        const cfg = PROVIDERS[provider];
        if (provider === 'custom') {
            customEndpointGroup.style.display = 'block';
        } else {
            customEndpointGroup.style.display = 'none';
            document.getElementById('api-endpoint').value = cfg.endpoint;
        }
        modelInput.value = cfg.model;
    });

    document.getElementById('toggle-key-visibility').addEventListener('click', () => {
        const keyInput = document.getElementById('api-key');
        keyInput.type = keyInput.type === 'password' ? 'text' : 'password';
    });

    // ═════════════════════════════════════════════════
    // GERÇEK VERİ TOPLAMA KATMANI
    // ═════════════════════════════════════════════════

    // ─── Google PageSpeed Insights API ──────────────
    async function fetchPageSpeedData(url) {
        const psKey = localStorage.getItem('nex_pagespeed_key') || '';
        const keyParam = psKey ? `&key=${psKey}` : '';
        const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&category=accessibility&category=seo&category=best-practices${keyParam}`;

        const maxRetries = 2;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                if (attempt > 0) {
                    // Rate limit durumunda bekleme süresi (üssel geri çekilme)
                    const waitMs = 3000 * attempt;
                    updateLoadingDetail(`PageSpeed rate limit — ${waitMs / 1000}s bekleniyor (${url.replace(/https?:\/\/(www\.)?/, '').split('/')[0]})...`);
                    await new Promise(r => setTimeout(r, waitMs));
                }

                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 30000);
                const response = await fetch(apiUrl, { signal: controller.signal });
                clearTimeout(timeoutId);

                if (response.status === 429) {
                    if (attempt < maxRetries) continue;
                    throw new Error('PageSpeed API rate limit aşıldı');
                }
                if (!response.ok) throw new Error(`PageSpeed API ${response.status}`);
                const data = await response.json();

                const categories = data.lighthouseResult?.categories || {};
                const audits = data.lighthouseResult?.audits || {};
                const fieldData = data.loadingExperience?.metrics || {};

                return {
                    source: 'Google PageSpeed Insights',
                    performance: Math.round((categories.performance?.score || 0) * 100),
                    accessibility: Math.round((categories.accessibility?.score || 0) * 100),
                    seo: Math.round((categories.seo?.score || 0) * 100),
                    bestPractices: Math.round((categories['best-practices']?.score || 0) * 100),
                    lcp: audits['largest-contentful-paint']?.displayValue || 'N/A',
                    cls: audits['cumulative-layout-shift']?.displayValue || 'N/A',
                    tbt: audits['total-blocking-time']?.displayValue || 'N/A',
                    speedIndex: audits['speed-index']?.displayValue || 'N/A',
                    fcp: audits['first-contentful-paint']?.displayValue || 'N/A',
                    interactive: audits['interactive']?.displayValue || 'N/A',
                    fieldLcp: fieldData.LARGEST_CONTENTFUL_PAINT_MS?.percentile || null,
                    fieldFid: fieldData.FIRST_INPUT_DELAY_MS?.percentile || null,
                    fieldCls: fieldData.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile || null,
                    issues: extractLighthouseIssues(audits)
                };
            } catch (err) {
                if (attempt >= maxRetries) {
                    console.warn(`PageSpeed hatası (${url}):`, err.message);
                    return null;
                }
            }
        }
        return null;
    }

    function extractLighthouseIssues(audits) {
        const issues = [];
        const importantAudits = [
            'color-contrast', 'image-alt', 'meta-description', 'document-title',
            'http-status-code', 'is-crawlable', 'link-text', 'tap-targets',
            'font-size', 'viewport', 'heading-order', 'html-has-lang',
            'aria-roles', 'button-name', 'label'
        ];

        for (const id of importantAudits) {
            const audit = audits[id];
            if (audit && audit.score !== null && audit.score < 1) {
                issues.push({
                    id,
                    title: audit.title,
                    description: audit.description?.split('.')[0],
                    score: audit.score
                });
            }
        }
        return issues;
    }

    // ─── HTML Çekme ve Analiz ───────────────────────
    async function fetchSiteHTML(url) {
        for (const proxyFn of CORS_PROXIES) {
            try {
                const proxyUrl = proxyFn(url);
                const controller = new AbortController();
                const tid = setTimeout(() => controller.abort(), 20000);
                const response = await fetch(proxyUrl, { signal: controller.signal });
                clearTimeout(tid);
                if (!response.ok) continue;
                const html = await response.text();
                if (html.length > 200 && html.includes('<')) return html;
            } catch {
                continue;
            }
        }
        return null;
    }

    function analyzeSiteHTML(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');

        return {
            cx: detectCXSignals(doc, html),
            funnel: detectFunnelElements(doc, html),
            marketing: detectMarketingTools(html),
            messaging: detectMessaging(doc, html),
            meta: extractMetaInfo(doc)
        };
    }

    // ─── Mesajlaşma ve Dil Analizi ──────────────────
    function detectMessaging(doc, html) {
        const h1 = doc.querySelector('h1')?.textContent?.trim() || '';
        const h2s = Array.from(document.querySelectorAll('h2')).slice(0, 3).map(h => h.textContent?.trim()).filter(t => t);
        
        // Ana metin bloklarından örnek al (ilk 600 karakter)
        const bodyContent = doc.body?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 600) || '';

        return {
            h1,
            h2s,
            contentPreview: bodyContent
        };
    }

    // ─── CX Sinyal Tespiti ──────────────────────────
    function detectCXSignals(doc, html) {

        // Canlı Chat Widget Tespiti
        const chatTools = [];
        const chatPatterns = [
            { name: 'Intercom', pattern: /intercom/i },
            { name: 'Zendesk', pattern: /zopim|zendesk/i },
            { name: 'Drift', pattern: /drift\.com|drift\.js/i },
            { name: 'Crisp', pattern: /crisp\.chat/i },
            { name: 'Tidio', pattern: /tidio/i },
            { name: 'LiveChat', pattern: /livechat/i },
            { name: 'Tawk.to', pattern: /tawk\.to/i },
            { name: 'HubSpot Chat', pattern: /hubspot.*chat|hs-chat/i },
            { name: 'Freshchat', pattern: /freshchat/i },
            { name: 'Olark', pattern: /olark/i },
            { name: 'WhatsApp Widget', pattern: /wa\.me|whatsapp.*widget|api\.whatsapp/i }
        ];
        for (const tool of chatPatterns) {
            if (tool.pattern.test(html)) chatTools.push(tool.name);
        }

        // Sosyal Kanıt Tespiti
        const socialProofSignals = [];
        if (/testimonial|müşteri\s*yor|review|yorum|değerlendirme/i.test(html)) socialProofSignals.push('Müşteri Yorumları');
        if (/case.?study|başarı\s*hikaye/i.test(html)) socialProofSignals.push('Vaka Çalışmaları');
        if (/trusted.?by|güvenen|tercih\s*eden/i.test(html)) socialProofSignals.push('"Güvenen Markalar" Bölümü');
        if (/logo.?wall|logo.?strip|partners?|client/i.test(html)) socialProofSignals.push('Partner/Müşteri Logoları');
        if (/rating|stars?|puanlama|yıldız/i.test(html)) socialProofSignals.push('Puan/Yıldız Gösterimi');
        if (/(\d+[\.,]?\d*)\s*\+?\s*(user|müşteri|customer|client|kullanıcı)/i.test(html)) socialProofSignals.push('Kullanıcı Sayısı Gösterimi');

        // Güven Sinyalleri
        const trustSignals = [];
        if (/ssl|https|güvenli|secure/i.test(html) && /badge|rozet|shield|seal/i.test(html)) trustSignals.push('Güvenlik Rozeti');
        if (/money.?back|para\s*iade|garanti|guarantee/i.test(html)) trustSignals.push('İade Garantisi');
        if (/gdpr|kvkk|gizlilik|privacy/i.test(html)) trustSignals.push('Gizlilik/KVKK Uyumu');
        if (/iso\s*\d|sertifik|certificate/i.test(html)) trustSignals.push('Sertifikasyon');
        if (/free.?trial|ücretsiz\s*dene|deneme/i.test(html)) trustSignals.push('Ücretsiz Deneme');

        // İletişim Kanalları
        const contactMethods = [];
        if (doc.querySelector('a[href^="mailto:"]')) contactMethods.push('E-posta');
        if (doc.querySelector('a[href^="tel:"]') || /\+?\d[\d\s\-()]{8,}/i.test(html)) contactMethods.push('Telefon');
        if (chatTools.length > 0) contactMethods.push('Canlı Chat');
        if (/contact.?form|iletişim\s*form|bize\s*ulaş/i.test(html)) contactMethods.push('İletişim Formu');

        return {
            chatTools,
            socialProofSignals,
            trustSignals,
            contactMethods,
            hasChat: chatTools.length > 0,
            hasSocialProof: socialProofSignals.length > 0,
            hasTrustSignals: trustSignals.length > 0
        };
    }

    // ─── Huni Elemanları Tespiti ─────────────────────
    function detectFunnelElements(doc, html) {

        // Form Tespiti
        const forms = doc.querySelectorAll('form');
        const formTypes = [];
        forms.forEach(form => {
            const action = (form.action || '').toLowerCase();
            const inputs = form.querySelectorAll('input');
            const inputTypes = Array.from(inputs).map(i => i.type?.toLowerCase() || i.name?.toLowerCase() || '');
            const formText = form.textContent?.toLowerCase() || '';

            if (/login|giriş|sign.?in/i.test(formText + action)) formTypes.push('Giriş Formu');
            else if (/signup|register|kayıt|kaydol|sign.?up/i.test(formText + action)) formTypes.push('Kayıt Formu');
            else if (/newsletter|bülten|abone|subscribe/i.test(formText + action)) formTypes.push('Bülten Aboneliği');
            else if (/contact|iletişim|mesaj/i.test(formText + action)) formTypes.push('İletişim Formu');
            else if (/search|ara/i.test(formText + action)) formTypes.push('Arama Formu');
            else if (inputTypes.includes('email') || inputTypes.includes('password')) formTypes.push('Kimlik Doğrulama Formu');
            else formTypes.push('Form');
        });

        // CTA Tespiti
        const ctaElements = [];
        const buttons = doc.querySelectorAll('a, button');
        const ctaKeywords = /buy|satın|purchase|dene|try|start|başla|get\s*started|sign\s*up|kaydol|demo|free|ücretsiz|plan|fiyat|price|contact|iletişim|subscribe|abone/i;
        buttons.forEach(el => {
            const text = el.textContent?.trim();
            if (text && text.length < 60 && ctaKeywords.test(text)) {
                ctaElements.push(text.replace(/\s+/g, ' '));
            }
        });
        // Benzersiz CTA'lar
        const uniqueCTAs = [...new Set(ctaElements)].slice(0, 10);

        // Sayfa Yapısı Tespiti
        const detectedPages = [];
        const links = doc.querySelectorAll('a[href]');
        const pagePatterns = [
            { name: 'Fiyatlandırma', pattern: /pricing|fiyat|plan/i },
            { name: 'Hakkımızda', pattern: /about|hakkımızda|hakkinda/i },
            { name: 'Blog', pattern: /blog|yazılar|makaleler/i },
            { name: 'İletişim', pattern: /contact|iletişim|iletisim/i },
            { name: 'SSS/FAQ', pattern: /faq|sss|sıkça|sikca/i },
            { name: 'Kayıt/Signup', pattern: /signup|register|kaydol|kayıt/i },
            { name: 'Giriş/Login', pattern: /login|signin|giriş|giris/i },
            { name: 'Demo', pattern: /demo/i },
            { name: 'Özellikler', pattern: /features|özellik|ozellik/i },
            { name: 'Destek', pattern: /support|help|destek|yardım/i },
            { name: 'Dokümantasyon', pattern: /docs|documentation|dokuman/i }
        ];

        links.forEach(link => {
            const href = link.href || '';
            const text = link.textContent || '';
            for (const page of pagePatterns) {
                if (page.pattern.test(href) || page.pattern.test(text)) {
                    if (!detectedPages.includes(page.name)) detectedPages.push(page.name);
                }
            }
        });

        // E-ticaret sinyalleri
        const ecommerceSignals = [];
        if (/add.?to.?cart|sepete?\s*ekle|cart|sepet/i.test(html)) ecommerceSignals.push('Alışveriş Sepeti');
        if (/checkout|ödeme|payment/i.test(html)) ecommerceSignals.push('Ödeme Sayfası');
        if (/wishlist|favori|istek\s*listesi/i.test(html)) ecommerceSignals.push('İstek Listesi');
        if (/product|ürün|urun/i.test(html) && /price|fiyat|\₺|\$|€/i.test(html)) ecommerceSignals.push('Ürün Kataloğu');

        return {
            formCount: forms.length,
            formTypes: [...new Set(formTypes)],
            ctaTexts: uniqueCTAs,
            detectedPages,
            ecommerceSignals,
            hasPricing: /pricing|fiyat|plan/i.test(html),
            hasSignup: /signup|register|kaydol|kayıt/i.test(html),
            hasFreeTrialCTA: /free.?trial|ücretsiz\s*dene|deneme/i.test(html)
        };
    }

    // ─── Pazarlama Araç Tespiti ─────────────────────
    function detectMarketingTools(html) {
        const detectedTools = [];

        const toolPatterns = [
            // Analitik
            { name: 'Google Analytics (GA4)', category: 'Analitik', pattern: /gtag|google-analytics|googletagmanager|G-[A-Z0-9]+|UA-\d/i },
            { name: 'Google Tag Manager', category: 'Analitik', pattern: /googletagmanager\.com\/gtm/i },
            { name: 'Hotjar', category: 'Analitik', pattern: /hotjar/i },
            { name: 'Microsoft Clarity', category: 'Analitik', pattern: /clarity\.ms/i },
            { name: 'Mixpanel', category: 'Analitik', pattern: /mixpanel/i },
            { name: 'Segment', category: 'Analitik', pattern: /segment\.com|segment\.io|analytics\.js/i },
            { name: 'Amplitude', category: 'Analitik', pattern: /amplitude/i },
            { name: 'Heap Analytics', category: 'Analitik', pattern: /heap\.io|heapanalytics/i },
            { name: 'Yandex Metrica', category: 'Analitik', pattern: /mc\.yandex|yandex.*metrica/i },
            { name: 'Plausible', category: 'Analitik', pattern: /plausible\.io/i },
            { name: 'Matomo/Piwik', category: 'Analitik', pattern: /matomo|piwik/i },

            // Reklam Pikselleri
            { name: 'Facebook/Meta Pixel', category: 'Reklam', pattern: /fbq\(|facebook.*pixel|connect\.facebook\.net|fbevents/i },
            { name: 'Google Ads', category: 'Reklam', pattern: /googleads|google_conversion|AW-\d+|gads/i },
            { name: 'LinkedIn Insight Tag', category: 'Reklam', pattern: /linkedin.*insight|snap\.licdn|_linkedin_data_partner/i },
            { name: 'Twitter/X Pixel', category: 'Reklam', pattern: /twq\(|twitter.*pixel|static\.ads-twitter/i },
            { name: 'TikTok Pixel', category: 'Reklam', pattern: /tiktok.*pixel|analytics\.tiktok/i },
            { name: 'Pinterest Tag', category: 'Reklam', pattern: /pintrk|pinterest.*tag/i },
            { name: 'Criteo', category: 'Reklam', pattern: /criteo/i },
            { name: 'Google AdSense', category: 'Reklam', pattern: /adsense|pagead2\.googlesyndication/i },

            // Pazarlama Otomasyonu
            { name: 'HubSpot', category: 'Otomasyon', pattern: /hubspot/i },
            { name: 'Mailchimp', category: 'Otomasyon', pattern: /mailchimp/i },
            { name: 'ActiveCampaign', category: 'Otomasyon', pattern: /activecampaign/i },
            { name: 'Klaviyo', category: 'Otomasyon', pattern: /klaviyo/i },
            { name: 'SendGrid', category: 'Otomasyon', pattern: /sendgrid/i },
            { name: 'Brevo (Sendinblue)', category: 'Otomasyon', pattern: /sendinblue|brevo/i },

            // SEO / İçerik
            { name: 'Schema.org (Yapısal Veri)', category: 'SEO', pattern: /schema\.org|application\/ld\+json/i },
            { name: 'Open Graph Etiketleri', category: 'SEO', pattern: /og:title|og:description|og:image/i },
            { name: 'Twitter Card Etiketleri', category: 'SEO', pattern: /twitter:card|twitter:title/i },
            { name: 'Canonical URL', category: 'SEO', pattern: /rel=["']canonical/i },
            { name: 'Hreflang', category: 'SEO', pattern: /hreflang/i },

            // A/B Test & Optimizasyon
            { name: 'Google Optimize', category: 'Optimizasyon', pattern: /googleoptimize|optimize\.google/i },
            { name: 'Optimizely', category: 'Optimizasyon', pattern: /optimizely/i },
            { name: 'VWO', category: 'Optimizasyon', pattern: /visualwebsiteoptimizer|vwo/i },

            // CMS / Platform
            { name: 'WordPress', category: 'Platform', pattern: /wp-content|wp-includes|wordpress/i },
            { name: 'Shopify', category: 'Platform', pattern: /shopify|myshopify/i },
            { name: 'Webflow', category: 'Platform', pattern: /webflow/i },
            { name: 'Wix', category: 'Platform', pattern: /wix\.com|wixstatic/i },
            { name: 'Squarespace', category: 'Platform', pattern: /squarespace/i },
            { name: 'Next.js', category: 'Platform', pattern: /__next|next\.js|_next\//i },
            { name: 'React', category: 'Platform', pattern: /__react|react-root|reactroot|_reactRootContainer/i },
            { name: 'Vue.js', category: 'Platform', pattern: /vue\.js|vue\.min|__vue/i }
        ];

        for (const tool of toolPatterns) {
            if (tool.pattern.test(html)) {
                detectedTools.push({ name: tool.name, category: tool.category });
            }
        }

        // Kategorilere göre grupla
        const byCategory = {};
        for (const tool of detectedTools) {
            if (!byCategory[tool.category]) byCategory[tool.category] = [];
            byCategory[tool.category].push(tool.name);
        }

        return {
            detectedTools,
            byCategory,
            totalTools: detectedTools.length,
            hasAnalytics: (byCategory['Analitik'] || []).length > 0,
            hasAdPixels: (byCategory['Reklam'] || []).length > 0,
            hasAutomation: (byCategory['Otomasyon'] || []).length > 0,
            hasSEO: (byCategory['SEO'] || []).length > 0
        };
    }

    // ─── Meta Bilgi Çıkarma ─────────────────────────
    function extractMetaInfo(doc) {
        const getMeta = (name) => {
            const el = doc.querySelector(`meta[name="${name}"], meta[property="${name}"]`);
            return el?.getAttribute('content') || null;
        };

        return {
            title: doc.querySelector('title')?.textContent || null,
            description: getMeta('description'),
            ogTitle: getMeta('og:title'),
            ogDescription: getMeta('og:description'),
            ogImage: getMeta('og:image'),
            viewport: getMeta('viewport'),
            lang: doc.documentElement?.getAttribute('lang') || null,
            favicon: doc.querySelector('link[rel*="icon"]')?.getAttribute('href') || null
        };
    }

    // ═════════════════════════════════════════════════
    // ANA ANALİZ AKIŞI
    // ═════════════════════════════════════════════════

    async function performAnalysis() {
        const sourceUrl = document.getElementById('source-url').value.trim();
        const competitorUrls = document.getElementById('competitor-urls').value.split(/\s+/).filter(u => u.trim());

        if (!sourceUrl) { showToast('Lütfen web sitenizin URL\'sini girin.'); return; }
        if (competitorUrls.length === 0) { showToast('Lütfen en az bir rakip URL\'si ekleyin.'); return; }
        if (competitorUrls.length > 5) { showToast('En fazla 5 rakip ekleyebilirsiniz.'); return; }

        const allUrls = [sourceUrl, ...competitorUrls];
        for (const url of allUrls) {
            try { new URL(url); } catch {
                showToast(`Geçersiz URL: ${url}`);
                return;
            }
        }

        state.isAnalyzing = true;
        startBtn.querySelector('.btn-text').classList.add('hidden');
        startBtn.querySelector('.btn-loading').classList.remove('hidden');
        startBtn.disabled = true;
        switchView('dashboard');
        renderLoading();

        try {
            // 1. HTML taramalarını paralel başlat
            updateLoadingStep(0, 'HTML taramaları başlatılıyor...');
            const htmlPromises = allUrls.map(url => fetchSiteHTML(url));

            // 2. PageSpeed isteklerini SIRALI yap (rate limit'ten kaçınmak için)
            updateLoadingStep(1, 'PageSpeed Insights verileri çekiliyor...');
            const pageSpeedResults = [];
            for (let i = 0; i < allUrls.length; i++) {
                const shortName = allUrls[i].replace(/https?:\/\/(www\.)?/, '').split('/')[0];
                updateLoadingDetail(`PageSpeed: ${shortName} (${i + 1}/${allUrls.length})...`);
                const ps = await fetchPageSpeedData(allUrls[i]);
                pageSpeedResults.push(ps);
                // Rate limit'ten kaçınmak için istekler arası bekleme
                if (i < allUrls.length - 1) {
                    await new Promise(r => setTimeout(r, 1500));
                }
            }

            // 3. HTML sonuçlarını bekle
            updateLoadingStep(2, 'HTML analiz ediliyor...');
            const htmlResults = await Promise.all(htmlPromises);

            // 4. Sonuçları birleştir
            const realDataResults = allUrls.map((url, i) => {
                const html = htmlResults[i];
                const htmlAnalysis = html ? analyzeSiteHTML(html) : null;
                return {
                    url,
                    name: url.replace(/https?:\/\/(www\.)?/, '').split('.')[0].split('/')[0],
                    pageSpeed: pageSpeedResults[i],
                    htmlAnalysis,
                    dataCollected: {
                        pageSpeedOk: !!pageSpeedResults[i],
                        htmlOk: !!htmlAnalysis
                    }
                };
            });

            updateLoadingStep(2, 'Veriler derleniyor...');

            // 2. Veri yapılarını oluştur
            const analyses = realDataResults.map((data, idx) => buildAnalysisFromRealData(data, idx === 0));

            updateLoadingStep(2, 'Veriler derleniyor...');

            state.analysis = analyses;

            // 3. AI ile stratejik yorum (API anahtarı varsa)
            if (state.config.apiKey) {
                updateLoadingStep(3, 'Yapay zeka ile stratejik değerlendirme...');
                try {
                    const aiResults = await fetchAIInterpretation(realDataResults);
                    if (aiResults.roadmap) state.roadmap = aiResults.roadmap;
                    // AI yorumlarını analizlere ekle
                    if (aiResults.interpretations) {
                        aiResults.interpretations.forEach((interp, idx) => {
                            if (state.analysis[idx]) {
                                state.analysis[idx].aiInterpretation = interp;
                            }
                        });
                    }
                } catch (aiErr) {
                    console.warn('AI yorumlama hatası:', aiErr);
                    showToast('Gerçek veriler toplandı, ancak AI yorumu alınamadı.');
                }
            } else {
                state.roadmap = null;
                showToast('Gerçek veriler toplandı. Stratejik yol haritası için Ayarlar\'dan API anahtarı ekleyin.');
            }

            saveToHistory(sourceUrl, competitorUrls);
            renderResults('overview');

        } catch (error) {
            console.error(error);
            showToast('Analiz hatası: ' + (error.message || 'Bilinmeyen hata'));
            renderEmptyDashboard();
        } finally {
            state.isAnalyzing = false;
            startBtn.querySelector('.btn-text').classList.remove('hidden');
            startBtn.querySelector('.btn-loading').classList.add('hidden');
            startBtn.disabled = false;
        }
    }

    function buildAnalysisFromRealData(data, isSource) {
        const ps = data.pageSpeed;
        const ha = data.htmlAnalysis;

        return {
            name: data.name,
            url: data.url,
            isSource,
            dataSources: data.dataCollected,

            // UX — Tamamen gerçek PageSpeed Insights verisi
            ux: ps ? {
                source: 'Google PageSpeed Insights (Lighthouse)',
                performance: ps.performance,
                accessibility: ps.accessibility,
                seo: ps.seo,
                bestPractices: ps.bestPractices,
                coreWebVitals: {
                    lcp: ps.lcp,
                    cls: ps.cls,
                    tbt: ps.tbt,
                    fcp: ps.fcp,
                    speedIndex: ps.speedIndex,
                    interactive: ps.interactive
                },
                fieldData: {
                    lcp: ps.fieldLcp,
                    fid: ps.fieldFid,
                    cls: ps.fieldCls
                },
                issues: ps.issues || []
            } : null,

            // CX — Gerçek HTML taramasından tespit edilen sinyaller
            cx: ha ? {
                source: 'HTML Tarama & Pattern Tespiti',
                ...ha.cx
            } : null,

            // Huni — Gerçek HTML taramasından tespit edilen elemanlar
            funnel: ha ? {
                source: 'HTML Tarama & Sayfa Yapısı Analizi',
                ...ha.funnel
            } : null,

            // Pazarlama — Gerçek script/tag tespiti
            marketing: ha ? {
                source: 'Script & Tag Tespiti',
                ...ha.marketing
            } : null,

            meta: ha ? ha.meta : null,
            aiInterpretation: null
        };
    }

    // ─── AI Stratejik Yorumlama ─────────────────────
    async function fetchAIInterpretation(realDataResults) {
        const dataForAI = realDataResults.map(d => ({
            url: d.url,
            name: d.name,
            pageSpeed: d.pageSpeed ? {
                performance: d.pageSpeed.performance,
                accessibility: d.pageSpeed.accessibility,
                seo: d.pageSpeed.seo,
                bestPractices: d.pageSpeed.bestPractices,
                lcp: d.pageSpeed.lcp,
                cls: d.pageSpeed.cls,
                issues: (d.pageSpeed.issues || []).slice(0, 5)
            } : 'veri alınamadı',
            cx: d.htmlAnalysis?.cx || 'veri alınamadı',
            funnel: d.htmlAnalysis?.funnel || 'veri alınamadı',
            marketing: d.htmlAnalysis?.marketing ? {
                detectedTools: d.htmlAnalysis.marketing.detectedTools,
                totalTools: d.htmlAnalysis.marketing.totalTools
            } : 'veri alınamadı',
            messaging: d.htmlAnalysis?.messaging || 'veri alınamadı'
        }));

        const prompt = `Sen dünya çapında bir SaaS Strateji Danışmanısın. Aşağıda GERÇEK VERİLER (Google PageSpeed Insights + HTML tarama sonuçları + Mesajlaşma Örnekleri) var. Bu verilere dayanarak YALNIZCA kanıta dayalı yorumlar yap.

VERİ KAYNAKLARI:
- UX Puanları: Google Lighthouse (PageSpeed Insights API)
- CX Sinyalleri: HTML içinde tespit edilen chat, güven rozetleri vb.
- Pazarlama Araçları: Tespit edilen script'ler
- Mesajlaşma: Sitedeki H1, H2 başlıkları ve ana metin örnekleri

TOPLANAN GERÇEK VERİLER:
${JSON.stringify(dataForAI, null, 2)}

İlk site (index 0) MÜŞTERİ'nin sitesi, diğerleri RAKİP.

GÖREV:
1. STRATEJİK SWOT ANALİZİ: Her site için veriye dayalı SWOT matrisi oluştur.
2. REKABETÇİ BOŞLUK ANALİZİ: Müşteri sitesinin rakiplere göre eksiklerini tespit et.
3. KOPYALAMA VE PERSONA ANALİZİ: Her sitenin hangi kullanıcı profilini hedeflediğini (Persona), dilin ne kadar karmaşık olduğunu (Clarity) ve markanın tonunu (Tone) analiz et.
4. PROFESYONEL YOL HARİTASI (SADECE MÜŞTERİ): ROI odaklı 3-5 aksiyon maddesi üret.

JSON FORMATI:
{
  "interpretations": [
    {
      "url": "site URL",
      "summary": "2-3 cümle stratejik özet",
      "swot": { ... },
      "gap_analysis": [ ... ],
      "copy_analysis": {
        "target_persona": "Hedef kitle tanımı (Örn: Kurumsal IT Yöneticileri)",
        "clarity_score": 0-100 (100 = çok net),
        "tone": "Marka tonu (Örn: Profesyonel, Teknik, Güven verici)",
        "messaging_critique": "Kısaca mesajın etkinliği hakkında kritik"
      }
    }
  ],
  "roadmap": [ ... ]
}`;

        const provider = state.config.provider || 'openai';
        const cfg = PROVIDERS[provider] || PROVIDERS.custom;
        const model = state.config.model || cfg.model;
        const key = state.config.apiKey;

        let url = state.config.endpoint || cfg.endpoint;
        if (cfg.buildUrl) url = cfg.buildUrl(url, model, key);

        const response = await fetch(url, {
            method: 'POST',
            headers: cfg.buildHeaders(key),
            body: JSON.stringify(cfg.buildBody(model, prompt))
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            throw new Error(`API Hatası ${response.status}: ${errText.slice(0, 200)}`);
        }

        const responseData = await response.json();
        const content = cfg.parseResponse(responseData);

        const parsed = JSON.parse(content);
        return parsed;
    }

    // ═════════════════════════════════════════════════
    // RENDER İŞLEMLERİ
    // ═════════════════════════════════════════════════

    function renderLoading() {
        resultsContainer.classList.remove('hidden');
        document.getElementById('action-roadmap').classList.add('hidden');
        resultsContainer.innerHTML = `
            <div class="loading-state">
                <div class="spinner"></div>
                <p>Gerçek veriler toplanıyor...</p>
                <div class="loading-steps">
                    <div class="loading-step active" id="ls-0">Web siteleri taranıyor</div>
                    <div class="loading-step" id="ls-1">PageSpeed Insights verileri çekiliyor</div>
                    <div class="loading-step" id="ls-2">HTML analiz ediliyor</div>
                    <div class="loading-step" id="ls-3">Veriler derleniyor</div>
                </div>
                <p id="loading-detail" style="font-size: 0.8rem; color: var(--text-muted); margin-top: 1rem;"></p>
            </div>
        `;
    }

    function updateLoadingStep(index, text) {
        const step = document.getElementById(`ls-${index}`);
        if (step) {
            step.classList.add('active');
            if (text) step.textContent = text;
        }
    }

    function updateLoadingDetail(text) {
        const detail = document.getElementById('loading-detail');
        if (detail) detail.textContent = text;
    }

    function renderEmptyDashboard() {
        resultsContainer.classList.remove('hidden');
        document.getElementById('action-roadmap').classList.add('hidden');
        resultsContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📊</div>
                <h3>İstihbarat Verisi Yok</h3>
                <p>Sonuçları görmek için ana ekrandan analiz başlatın.</p>
                <button class="btn-secondary" onclick="document.querySelector('[data-view=home]').click()" style="margin-top: 1rem">Analizci'ye Git</button>
            </div>
        `;
    }

    function renderResults(category) {
        if (!state.analysis) return;

        const roadmapContainer = document.getElementById('action-roadmap');
        const strategyView = document.getElementById('view-strategy');
        const copyView = document.getElementById('view-copy');
        
        // Hide/Show correct view containers
        roadmapContainer.classList.toggle('hidden', category !== 'roadmap');
        strategyView.classList.toggle('hidden', category !== 'strategy');
        copyView.classList.toggle('hidden', category !== 'copy');
        resultsContainer.classList.toggle('hidden', category === 'roadmap' || category === 'strategy' || category === 'copy');

        if (category === 'roadmap') { renderRoadmap(); return; }
        if (category === 'strategy') { renderStrategy(); return; }
        if (category === 'copy') { renderCopyAnalysis(); return; }
        if (category === 'compare') { renderComparisonTable(); return; }

        resultsContainer.innerHTML = '';
        state.analysis.forEach((data, idx) => {
            const card = document.createElement('div');
            card.className = 'analysis-card glass-card';
            if (idx === 0) card.classList.add('source-card');

            let content = `
                <div class="card-header">
                    <div class="score-badge">${idx === 0 ? '★ SİZİN MARKA' : 'RAKİP'}</div>
                    <span class="brand-name">${data.name.toUpperCase()}</span>
                </div>
                <div class="card-url">${data.url}</div>
                <div class="data-sources">
                    ${data.dataSources.pageSpeedOk ? '<span class="source-tag ok">PageSpeed ✓</span>' : '<span class="source-tag fail">PageSpeed ✕</span>'}
                    ${data.dataSources.htmlOk ? '<span class="source-tag ok">HTML Tarama ✓</span>' : '<span class="source-tag fail">HTML Tarama ✕</span>'}
                </div>
            `;

            if (category === 'overview' || category === 'ux') {
                content += renderUXSection(data);
            }

            if (category === 'overview' || category === 'cx') {
                content += renderCXSection(data);
            }

            if (category === 'funnel') {
                content += renderFunnelSection(data);
            }

            if (category === 'marketing') {
                content += renderMarketingSection(data);
            }

            // AI Yorumu (varsa)
            if (data.aiInterpretation && category === 'overview') {
                const interp = data.aiInterpretation;
                content += `
                    <div class="result-section ai-section">
                        <label class="section-label">🤖 STRATEJİK ÖZET</label>
                        <p class="ai-summary" style="margin-bottom: 1rem;">${interp.summary || ''}</p>
                        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                            <span class="signal-tag detected" style="background: rgba(74, 222, 128, 0.1); color: #4ade80;">
                                ${interp.swot?.strengths?.length || 0} Güçlü Yön
                            </span>
                            <span class="signal-tag detected" style="background: rgba(248, 113, 113, 0.1); color: #f87171;">
                                ${interp.swot?.weaknesses?.length || 0} Zayıf Yön
                            </span>
                        </div>
                        <button class="btn-icon-sm" onclick="document.querySelector('[data-tab=strategy]').click()" style="margin-top: 1rem; width: 100%; justify-content: center; background: rgba(251, 191, 36, 0.1); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.2);">
                            <i class="fas fa-chart-pie"></i> Detaylı SWOT Analizini Gör
                        </button>
                    </div>
                `;
            }

            card.innerHTML = content;
            resultsContainer.appendChild(card);
        });
    }

    function renderUXSection(data) {
        if (!data.ux) return '<div class="result-section"><label class="section-label">UX VERİSİ</label><p class="no-data">PageSpeed verileri alınamadı.</p></div>';

        return `
            <div class="result-section">
                <label class="section-label">UX PERFORMANS — <span class="data-source-label">Google Lighthouse</span></label>
                <div class="score-grid">
                    ${renderScoreRing('Performans', data.ux.performance)}
                    ${renderScoreRing('Erişilebilirlik', data.ux.accessibility)}
                    ${renderScoreRing('SEO', data.ux.seo)}
                    ${renderScoreRing('En İyi Uyg.', data.ux.bestPractices)}
                </div>
                <div class="vitals-grid">
                    <div class="vital-item">
                        <span class="vital-label">LCP</span>
                        <span class="vital-value">${data.ux.coreWebVitals.lcp}</span>
                    </div>
                    <div class="vital-item">
                        <span class="vital-label">FCP</span>
                        <span class="vital-value">${data.ux.coreWebVitals.fcp}</span>
                    </div>
                    <div class="vital-item">
                        <span class="vital-label">CLS</span>
                        <span class="vital-value">${data.ux.coreWebVitals.cls}</span>
                    </div>
                    <div class="vital-item">
                        <span class="vital-label">TBT</span>
                        <span class="vital-value">${data.ux.coreWebVitals.tbt}</span>
                    </div>
                    <div class="vital-item">
                        <span class="vital-label">Hız İndeksi</span>
                        <span class="vital-value">${data.ux.coreWebVitals.speedIndex}</span>
                    </div>
                    <div class="vital-item">
                        <span class="vital-label">Etkileşime Hazır</span>
                        <span class="vital-value">${data.ux.coreWebVitals.interactive}</span>
                    </div>
                </div>
                ${data.ux.issues.length > 0 ? `
                    <div class="issues-list">
                        <label class="subsection-label">Tespit Edilen Sorunlar</label>
                        ${data.ux.issues.map(issue => `
                            <div class="issue-item">
                                <span class="issue-icon">${issue.score === 0 ? '🔴' : '🟡'}</span>
                                <span>${issue.title}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : '<p class="all-clear">✓ Kritik UX sorunu tespit edilmedi</p>'}
            </div>
        `;
    }

    function renderScoreRing(label, score) {
        return `
            <div class="score-ring-item">
                <svg class="score-ring" viewBox="0 0 120 120">
                    <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="8"/>
                    <circle cx="60" cy="60" r="52" fill="none" stroke="${scoreColor(score)}" stroke-width="8"
                        stroke-dasharray="${(score / 100) * 327} 327"
                        stroke-linecap="round" transform="rotate(-90 60 60)"/>
                    <text x="60" y="55" text-anchor="middle" font-size="26" font-weight="800" fill="white">${score}</text>
                    <text x="60" y="78" text-anchor="middle" font-size="10" fill="${scoreColor(score)}">${score >= 90 ? 'İYİ' : score >= 50 ? 'ORTA' : 'DÜŞÜK'}</text>
                </svg>
                <span class="score-ring-label">${label}</span>
            </div>
        `;
    }

    function renderCXSection(data) {
        if (!data.cx) return '<div class="result-section"><label class="section-label">CX VERİSİ</label><p class="no-data">HTML verileri alınamadı.</p></div>';

        return `
            <div class="result-section">
                <label class="section-label">CX SİNYALLERİ — <span class="data-source-label">HTML Tarama</span></label>

                <div class="signal-group">
                    <div class="signal-header">Canlı İletişim</div>
                    ${data.cx.chatTools.length > 0
                        ? data.cx.chatTools.map(t => `<span class="signal-tag detected">${t}</span>`).join('')
                        : '<span class="signal-tag not-detected">Chat widget tespit edilmedi</span>'
                    }
                </div>

                <div class="signal-group">
                    <div class="signal-header">Sosyal Kanıt</div>
                    ${data.cx.socialProofSignals.length > 0
                        ? data.cx.socialProofSignals.map(s => `<span class="signal-tag detected">${s}</span>`).join('')
                        : '<span class="signal-tag not-detected">Sosyal kanıt tespit edilmedi</span>'
                    }
                </div>

                <div class="signal-group">
                    <div class="signal-header">Güven Sinyalleri</div>
                    ${data.cx.trustSignals.length > 0
                        ? data.cx.trustSignals.map(s => `<span class="signal-tag detected">${s}</span>`).join('')
                        : '<span class="signal-tag not-detected">Güven sinyali tespit edilmedi</span>'
                    }
                </div>

                <div class="signal-group">
                    <div class="signal-header">İletişim Kanalları</div>
                    ${data.cx.contactMethods.length > 0
                        ? data.cx.contactMethods.map(c => `<span class="signal-tag detected">${c}</span>`).join('')
                        : '<span class="signal-tag not-detected">İletişim kanalı tespit edilmedi</span>'
                    }
                </div>
            </div>
        `;
    }

    function renderFunnelSection(data) {
        if (!data.funnel) return '<div class="result-section"><label class="section-label">HUNİ VERİSİ</label><p class="no-data">HTML verileri alınamadı.</p></div>';

        return `
            <div class="result-section">
                <label class="section-label">HUNİ ELEMANLARI — <span class="data-source-label">HTML Tarama</span></label>

                <div class="signal-group">
                    <div class="signal-header">Tespit Edilen Sayfalar (${data.funnel.detectedPages.length})</div>
                    <div class="detected-pages">
                        ${data.funnel.detectedPages.length > 0
                            ? data.funnel.detectedPages.map(p => `<span class="signal-tag detected">${p}</span>`).join('')
                            : '<span class="signal-tag not-detected">Sayfa bağlantısı tespit edilmedi</span>'
                        }
                    </div>
                </div>

                <div class="signal-group">
                    <div class="signal-header">Formlar (${data.funnel.formCount} adet)</div>
                    ${data.funnel.formTypes.length > 0
                        ? data.funnel.formTypes.map(f => `<span class="signal-tag detected">${f}</span>`).join('')
                        : '<span class="signal-tag not-detected">Form tespit edilmedi</span>'
                    }
                </div>

                <div class="signal-group">
                    <div class="signal-header">CTA (Aksiyon Çağrısı) Butonları</div>
                    ${data.funnel.ctaTexts.length > 0
                        ? data.funnel.ctaTexts.map(c => `<span class="signal-tag cta-tag">"${c}"</span>`).join('')
                        : '<span class="signal-tag not-detected">CTA tespit edilmedi</span>'
                    }
                </div>

                ${data.funnel.ecommerceSignals.length > 0 ? `
                    <div class="signal-group">
                        <div class="signal-header">E-Ticaret Sinyalleri</div>
                        ${data.funnel.ecommerceSignals.map(e => `<span class="signal-tag detected">${e}</span>`).join('')}
                    </div>
                ` : ''}

                <div class="funnel-flags">
                    <span class="flag-item ${data.funnel.hasPricing ? 'flag-yes' : 'flag-no'}">Fiyatlandırma ${data.funnel.hasPricing ? '✓' : '✕'}</span>
                    <span class="flag-item ${data.funnel.hasSignup ? 'flag-yes' : 'flag-no'}">Kayıt Formu ${data.funnel.hasSignup ? '✓' : '✕'}</span>
                    <span class="flag-item ${data.funnel.hasFreeTrialCTA ? 'flag-yes' : 'flag-no'}">Ücretsiz Deneme ${data.funnel.hasFreeTrialCTA ? '✓' : '✕'}</span>
                </div>
            </div>
        `;
    }

    function renderMarketingSection(data) {
        if (!data.marketing) return '<div class="result-section"><label class="section-label">PAZARLAMA VERİSİ</label><p class="no-data">HTML verileri alınamadı.</p></div>';

        const categories = data.marketing.byCategory;
        const categoryOrder = ['Analitik', 'Reklam', 'Otomasyon', 'SEO', 'Optimizasyon', 'Platform'];

        return `
            <div class="result-section">
                <label class="section-label">PAZARLAMA ARAÇLARI — <span class="data-source-label">Script & Tag Tespiti</span></label>
                <div class="tools-summary">Toplam <strong>${data.marketing.totalTools}</strong> araç/tag tespit edildi</div>

                ${categoryOrder.map(cat => {
                    const tools = categories[cat];
                    if (!tools || tools.length === 0) return '';
                    return `
                        <div class="signal-group">
                            <div class="signal-header">${cat} (${tools.length})</div>
                            ${tools.map(t => `<span class="signal-tag detected">${t}</span>`).join('')}
                        </div>
                    `;
                }).join('')}

                ${data.marketing.totalTools === 0 ? '<p class="no-data">Bilinen pazarlama aracı tespit edilmedi.</p>' : ''}
            </div>
        `;
    }

    function scoreColor(score) {
        if (score >= 90) return '#4ade80';
        if (score >= 50) return '#fbbf24';
        return '#f87171';
    }

    // ─── Karşılaştırma Tablosu ──────────────────────
    function renderComparisonTable() {
        if (!state.analysis || state.analysis.length < 2) {
            resultsContainer.innerHTML = '<div class="empty-state"><p>Karşılaştırma için en az 2 marka gerekli.</p></div>';
            return;
        }

        const metrics = [
            { label: 'Performans', get: d => d.ux ? d.ux.performance + '' : '-', getValue: d => d.ux?.performance || 0 },
            { label: 'Erişilebilirlik', get: d => d.ux ? d.ux.accessibility + '' : '-', getValue: d => d.ux?.accessibility || 0 },
            { label: 'SEO', get: d => d.ux ? d.ux.seo + '' : '-', getValue: d => d.ux?.seo || 0 },
            { label: 'En İyi Uygulamalar', get: d => d.ux ? d.ux.bestPractices + '' : '-', getValue: d => d.ux?.bestPractices || 0 },
            { label: 'LCP', get: d => d.ux?.coreWebVitals?.lcp || '-' },
            { label: 'CLS', get: d => d.ux?.coreWebVitals?.cls || '-' },
            { label: 'Chat Widget', get: d => d.cx?.hasChat ? '✓ Var' : '✕ Yok' },
            { label: 'Sosyal Kanıt', get: d => d.cx ? d.cx.socialProofSignals.length + ' sinyal' : '-' },
            { label: 'Form Sayısı', get: d => d.funnel ? d.funnel.formCount + '' : '-' },
            { label: 'CTA Sayısı', get: d => d.funnel ? d.funnel.ctaTexts.length + '' : '-' },
            { label: 'Araç/Tag Sayısı', get: d => d.marketing ? d.marketing.totalTools + '' : '-', getValue: d => d.marketing?.totalTools || 0 },
            { label: 'Reklam Pikseli', get: d => d.marketing?.hasAdPixels ? '✓ Var' : '✕ Yok' }
        ];

        const headerCells = state.analysis.map((d, i) =>
            `<th class="${i === 0 ? 'source-col' : ''}">${d.name.toUpperCase()}</th>`
        ).join('');

        const bodyRows = metrics.map(m => {
            const cells = state.analysis.map((d, i) => {
                let val = m.get(d);
                let cls = i === 0 ? 'source-col' : '';
                if (m.getValue) {
                    const scores = state.analysis.map(dd => m.getValue(dd));
                    const max = Math.max(...scores);
                    if (max > 0 && m.getValue(d) === max) cls += ' best-score';
                }
                return `<td class="${cls}">${val}</td>`;
            }).join('');
            return `<tr><td class="metric-label">${m.label}</td>${cells}</tr>`;
        }).join('');

        resultsContainer.innerHTML = `
            <div class="comparison-table-wrapper glass-card">
                <div class="comparison-note">Tüm veriler gerçek kaynaklardan toplanmıştır (Google Lighthouse + HTML Tarama)</div>
                <table class="comparison-table">
                    <thead><tr><th>Metrik</th>${headerCells}</tr></thead>
                    <tbody>${bodyRows}</tbody>
                </table>
            </div>
        `;
    }

    function renderCopyAnalysis() {
        const copyContent = document.getElementById('copy-content');
        if (!copyContent) return;
        copyContent.innerHTML = '';

        if (!state.analysis || state.analysis.length === 0) {
            copyContent.innerHTML = '<div class="empty-state"><p>Dil analizi verisi bulunamadı.</p></div>';
            return;
        }

        state.analysis.forEach((data, idx) => {
            const isSource = idx === 0;
            const interp = data.aiInterpretation;
            if (!interp || !interp.copy_analysis) return;

            const card = document.createElement('div');
            card.className = `analysis-card glass-card ${isSource ? 'source-card' : ''}`;
            
            const copy = interp.copy_analysis;
            
            card.innerHTML = `
                <div class="card-header">
                    <div class="score-badge" style="background: rgba(96, 165, 250, 0.2); color: #60a5fa;">
                        ${isSource ? '🎯 SİZİN MARKA' : 'RAKİP'}
                    </div>
                    <span class="brand-name">${data.name.toUpperCase()}</span>
                </div>
                
                <div class="persona-badge">
                    <i class="fas fa-user-tag"></i> ${copy.target_persona}
                </div>

                <div class="clarity-container">
                    <div class="clarity-header">
                        <span>Anlaşılırlık Skoru</span>
                        <span>%${copy.clarity_score}</span>
                    </div>
                    <div class="clarity-bar-bg">
                        <div class="clarity-bar-fill" style="width: ${copy.clarity_score}%"></div>
                    </div>
                </div>

                <div style="display: grid; gap: 1rem; margin-top: 1.5rem;">
                    <div class="tone-box">
                        <span class="tone-label">MARKA TONU</span>
                        <div style="font-weight: 600; color: #60a5fa;">${copy.tone}</div>
                    </div>
                    <div class="tone-box">
                        <span class="tone-label">MESAJ ANALİZİ</span>
                        <div style="font-size: 0.85rem; color: var(--text-muted);">${copy.messaging_critique}</div>
                    </div>
                </div>

                ${data.htmlAnalysis?.messaging?.h1 ? `
                    <div style="margin-top: 1.5rem; padding: 1rem; background: rgba(0,0,0,0.2); border-radius: 8px;">
                        <span class="tone-label">ANA BAŞLIK (H1)</span>
                        <div style="font-size: 0.9rem; font-weight: 300;">"${data.htmlAnalysis.messaging.h1}"</div>
                    </div>
                ` : ''}
            `;
            copyContent.appendChild(card);
        });
    }

    function renderStrategy() {
        const strategyContent = document.getElementById('strategy-content');
        if (!strategyContent) return;
        strategyContent.innerHTML = '';

        if (!state.analysis || state.analysis.length === 0) {
            strategyContent.innerHTML = '<div class="empty-state"><p>Stratejik analiz verisi bulunamadı.</p></div>';
            return;
        }

        state.analysis.forEach((data, idx) => {
            const isSource = idx === 0;
            const interp = data.aiInterpretation;
            if (!interp) return;

            const card = document.createElement('div');
            card.className = `analysis-card glass-card ${isSource ? 'source-card' : ''}`;
            
            let swotHtml = '';
            if (interp.swot) {
                swotHtml = `
                    <div class="swot-grid">
                        <div class="swot-box swot-s">
                            <h5><i class="fas fa-plus-circle"></i> Güçlü Yönler</h5>
                            <ul class="swot-list">${(interp.swot.strengths || []).map(s => `<li>${s}</li>`).join('')}</ul>
                        </div>
                        <div class="swot-box swot-w">
                            <h5><i class="fas fa-minus-circle"></i> Zayıf Yönler</h5>
                            <ul class="swot-list">${(interp.swot.weaknesses || []).map(w => `<li>${w}</li>`).join('')}</ul>
                        </div>
                        <div class="swot-box swot-o">
                            <h5><i class="fas fa-chart-line"></i> Fırsatlar</h5>
                            <ul class="swot-list">${(interp.swot.opportunities || []).map(o => `<li>${o}</li>`).join('')}</ul>
                        </div>
                        <div class="swot-box swot-t">
                            <h5><i class="fas fa-exclamation-triangle"></i> Tehditler</h5>
                            <ul class="swot-list">${(interp.swot.threats || []).map(t => `<li>${t}</li>`).join('')}</ul>
                        </div>
                    </div>
                `;
            }

            let gapHtml = '';
            if (isSource && interp.gap_analysis) {
                gapHtml = `
                    <div style="margin-top: 2rem; padding-top: 1.5rem; border-top: 1px solid var(--glass-border)">
                        <h4 style="margin-bottom: 1rem; color: #fbbf24;"><i class="fas fa-bridge"></i> Rekabetçi Boşluk Analizi</h4>
                        <div style="display: grid; gap: 1rem;">
                            ${interp.gap_analysis.map(gap => `
                                <div style="background: rgba(251, 191, 36, 0.05); padding: 1rem; border-radius: 8px; border: 1px solid rgba(251, 191, 36, 0.1)">
                                    <div style="font-weight: 700; font-size: 0.85rem; text-transform: uppercase; color: #fbbf24; margin-bottom: 0.25rem;">${gap.area}</div>
                                    <div style="font-size: 0.9rem; margin-bottom: 0.5rem;">${gap.comparison}</div>
                                    <div style="font-size: 0.85rem; color: var(--text-muted);"><i class="fas fa-magic"></i> <strong>Çözüm:</strong> ${gap.fix}</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                `;
            }

            card.innerHTML = `
                <div class="card-header">
                    <div class="score-badge">${isSource ? '★ SİZİN MARKA' : 'RAKİP'}</div>
                    <span class="brand-name">${data.name.toUpperCase()}</span>
                </div>
                <div class="card-url" style="margin-bottom:1rem">${data.url}</div>
                <p style="margin-bottom: 1.5rem; font-style: italic; color: var(--text-muted);">"${interp.summary || ''}"</p>
                ${swotHtml}
                ${gapHtml}
            `;
            strategyContent.appendChild(card);
        });
    }

    function renderRoadmap() {
        const roadmapItems = document.getElementById('roadmap-items');
        roadmapItems.innerHTML = '';

        if (!state.roadmap || state.roadmap.length === 0) {
            roadmapItems.innerHTML = `
                <div class="empty-state">
                    <p>Stratejik yol haritası oluşturmak için Ayarlar'dan bir AI API anahtarı yapılandırın.</p>
                </div>
            `;
            return;
        }

        state.roadmap.forEach((item, idx) => {
            const div = document.createElement('div');
            div.className = 'glass-card roadmap-item';
            div.style.animationDelay = `${idx * 0.1}s`;
            
            div.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1rem;">
                    <div style="display: flex; align-items: center; gap: 0.75rem;">
                        <span class="roadmap-number">${idx + 1}</span>
                        <h4 style="margin: 0;">${item.task}</h4>
                    </div>
                    <span class="priority-badge priority-${item.priority.toLowerCase()}">${item.priority}</span>
                </div>
                <p style="color: var(--text-muted); font-size: 0.9rem; line-height: 1.5; margin-bottom: 1.25rem;">${item.impact}</p>
                <div class="roadmap-meta">
                    <span class="roi-badge"><i class="fas fa-coins"></i> ROI: ${item.roi}</span>
                    <span class="effort-badge"><i class="fas fa-clock"></i> Zorluk: ${item.effort}</span>
                    ${item.evidence ? `<div style="width: 100%; margin-top: 0.75rem; font-size: 0.8rem; color: var(--accent); opacity: 0.8;"><i class="fas fa-search"></i> Kanıt: ${item.evidence}</div>` : ''}
                </div>
            `;
            roadmapItems.appendChild(div);
        });
    }

    // ─── Geçmiş ─────────────────────────────────────
    function saveToHistory(sourceUrl, competitors) {
        const entry = {
            id: Date.now(),
            date: new Date().toISOString(),
            sourceUrl,
            competitors,
            analysis: state.analysis,
            roadmap: state.roadmap
        };
        state.history.unshift(entry);
        if (state.history.length > 20) state.history = state.history.slice(0, 20);
        localStorage.setItem('nex_analytix_history', JSON.stringify(state.history));
    }

    function renderHistory() {
        const historyList = document.getElementById('history-list');
        if (state.history.length === 0) {
            historyList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon">📂</div>
                    <h3>Analiz Geçmişi Yok</h3>
                    <p>Sonuçları burada görmek için ilk analizinizi çalıştırın.</p>
                    <button class="btn-secondary" onclick="document.querySelector('[data-view=home]').click()" style="margin-top: 1rem">Analizci'ye Git</button>
                </div>
            `;
            return;
        }

        historyList.innerHTML = state.history.map(entry => {
            const date = new Date(entry.date);
            const dateStr = date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
            const timeStr = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
            const brandName = entry.sourceUrl.replace(/https?:\/\/(www\.)?/, '').split('.')[0];
            return `
                <div class="history-item glass-card" data-id="${entry.id}">
                    <div class="history-item-main">
                        <div class="history-item-info">
                            <div class="history-brand">${brandName}</div>
                            <div class="history-meta">${dateStr} · ${timeStr} · ${entry.competitors.length} rakibe karşı</div>
                            <div class="history-urls">${entry.competitors.map(c => `<span class="history-tag">${c.replace(/https?:\/\/(www\.)?/, '').split('/')[0]}</span>`).join('')}</div>
                        </div>
                        <div class="history-item-actions">
                            <button class="btn-secondary history-load" data-id="${entry.id}">Yükle</button>
                            <button class="btn-icon-sm history-delete" data-id="${entry.id}" title="Sil">✕</button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        historyList.querySelectorAll('.history-load').forEach(btn => {
            btn.addEventListener('click', () => loadHistoryEntry(parseInt(btn.dataset.id)));
        });
        historyList.querySelectorAll('.history-delete').forEach(btn => {
            btn.addEventListener('click', () => deleteHistoryEntry(parseInt(btn.dataset.id)));
        });
    }

    function loadHistoryEntry(id) {
        const entry = state.history.find(e => e.id === id);
        if (!entry) return;
        state.analysis = entry.analysis;
        state.roadmap = entry.roadmap;
        switchView('dashboard');
        renderResults('overview');
        showToast('Geçmişten analiz yüklendi.');
    }

    function deleteHistoryEntry(id) {
        state.history = state.history.filter(e => e.id !== id);
        localStorage.setItem('nex_analytix_history', JSON.stringify(state.history));
        renderHistory();
        showToast('Kayıt silindi.');
    }

    document.getElementById('clear-history').addEventListener('click', () => {
        if (state.history.length === 0) return;
        state.history = [];
        localStorage.setItem('nex_analytix_history', JSON.stringify(state.history));
        renderHistory();
        showToast('Geçmiş temizlendi.');
    });

    // ─── Dışa Aktarım ──────────────────────────────
    document.getElementById('export-pdf').addEventListener('click', () => exportPDF());
    document.getElementById('export-csv').addEventListener('click', () => exportCSV());

    function exportPDF() {
        if (!state.analysis) { showToast('Dışa aktarılacak veri yok.'); return; }
        const printWindow = window.open('', '_blank');
        const html = buildPrintHTML();
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.onload = () => { printWindow.print(); };
    }

    function buildPrintHTML() {
        let rows = '';
        state.analysis.forEach(data => {
            rows += `<div class="brand-section">
                <h2>${data.isSource ? '★ ' : ''}${data.name.toUpperCase()} — ${data.url}</h2>`;

            if (data.ux) {
                rows += `<h3>UX Performans (Google Lighthouse)</h3>
                <table>
                    <tr><td>Performans</td><td>${data.ux.performance}/100</td></tr>
                    <tr><td>Erişilebilirlik</td><td>${data.ux.accessibility}/100</td></tr>
                    <tr><td>SEO</td><td>${data.ux.seo}/100</td></tr>
                    <tr><td>En İyi Uygulamalar</td><td>${data.ux.bestPractices}/100</td></tr>
                    <tr><td>LCP</td><td>${data.ux.coreWebVitals.lcp}</td></tr>
                    <tr><td>CLS</td><td>${data.ux.coreWebVitals.cls}</td></tr>
                    <tr><td>TBT</td><td>${data.ux.coreWebVitals.tbt}</td></tr>
                </table>`;
                if (data.ux.issues.length > 0) {
                    rows += `<p><strong>Sorunlar:</strong> ${data.ux.issues.map(i => i.title).join(', ')}</p>`;
                }
            }

            if (data.cx) {
                rows += `<h3>CX Sinyalleri (HTML Tarama)</h3>
                <table>
                    <tr><td>Chat Araçları</td><td>${data.cx.chatTools.length > 0 ? data.cx.chatTools.join(', ') : 'Yok'}</td></tr>
                    <tr><td>Sosyal Kanıt</td><td>${data.cx.socialProofSignals.length > 0 ? data.cx.socialProofSignals.join(', ') : 'Yok'}</td></tr>
                    <tr><td>Güven Sinyalleri</td><td>${data.cx.trustSignals.length > 0 ? data.cx.trustSignals.join(', ') : 'Yok'}</td></tr>
                    <tr><td>İletişim</td><td>${data.cx.contactMethods.length > 0 ? data.cx.contactMethods.join(', ') : 'Yok'}</td></tr>
                </table>`;
            }

            if (data.funnel) {
                rows += `<h3>Huni Elemanları (HTML Tarama)</h3>
                <table>
                    <tr><td>Form Sayısı</td><td>${data.funnel.formCount}</td></tr>
                    <tr><td>Form Türleri</td><td>${data.funnel.formTypes.join(', ') || 'Yok'}</td></tr>
                    <tr><td>Tespit Edilen Sayfalar</td><td>${data.funnel.detectedPages.join(', ') || 'Yok'}</td></tr>
                    <tr><td>CTA Butonları</td><td>${data.funnel.ctaTexts.slice(0, 5).join(', ') || 'Yok'}</td></tr>
                    <tr><td>Fiyatlandırma</td><td>${data.funnel.hasPricing ? 'Var' : 'Yok'}</td></tr>
                    <tr><td>Kayıt Formu</td><td>${data.funnel.hasSignup ? 'Var' : 'Yok'}</td></tr>
                </table>`;
            }

            if (data.marketing) {
                rows += `<h3>Pazarlama Araçları (Script Tespiti)</h3>
                <table>
                    <tr><td>Toplam Araç</td><td>${data.marketing.totalTools}</td></tr>
                    ${Object.entries(data.marketing.byCategory).map(([cat, tools]) =>
                        `<tr><td>${cat}</td><td>${tools.join(', ')}</td></tr>`
                    ).join('')}
                </table>`;
            }

            if (data.aiInterpretation) {
                rows += `<h3>AI Stratejik Yorum</h3><p>${data.aiInterpretation.summary}</p>`;
            }

            rows += '</div>';
        });

        let roadmapHTML = '';
        if (state.roadmap && state.roadmap.length) {
            roadmapHTML = '<h2>Aksiyon Yol Haritası (AI Yorumu)</h2><table><tr><th>Görev</th><th>Öncelik</th><th>Etki</th><th>Dayanak</th></tr>';
            state.roadmap.forEach(item => {
                roadmapHTML += `<tr><td>${item.task}</td><td>${item.priority}</td><td>${item.impact}</td><td>${item.evidence || item.reason || ''}</td></tr>`;
            });
            roadmapHTML += '</table>';
        }

        return `<!DOCTYPE html><html lang="tr"><head><title>NexAnalytix Raporu</title>
        <style>
            body { font-family: 'Segoe UI', sans-serif; padding: 40px; color: #1a1a1a; }
            h1 { color: #6366f1; border-bottom: 2px solid #6366f1; padding-bottom: 10px; }
            h2 { color: #333; margin-top: 30px; }
            h3 { color: #6366f1; margin-top: 20px; font-size: 1rem; }
            table { width: 100%; border-collapse: collapse; margin: 10px 0; }
            td, th { padding: 8px 12px; border: 1px solid #ddd; text-align: left; font-size: 0.9rem; }
            th { background: #f3f4f6; font-weight: 600; }
            .brand-section { page-break-inside: avoid; margin-bottom: 30px; border-bottom: 1px solid #eee; padding-bottom: 20px; }
            .footer { margin-top: 40px; font-size: 0.8rem; color: #888; text-align: center; }
            .note { background: #f0f4ff; padding: 12px; border-radius: 6px; font-size: 0.85rem; color: #4338ca; margin: 15px 0; }
        </style></head><body>
        <h1>NexAnalytix — Rekabet İstihbarat Raporu</h1>
        <p style="color: #666;">Oluşturulma: ${new Date().toLocaleDateString('tr-TR', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
        <div class="note"><strong>Veri Kaynakları:</strong> UX verileri Google PageSpeed Insights (Lighthouse) API'den, CX/Huni/Pazarlama verileri doğrudan HTML tarama ve script tespitinden elde edilmiştir.</div>
        ${rows}
        ${roadmapHTML}
        <div class="footer">NexAnalytix tarafından oluşturuldu · Veriler gerçek kaynaklardan toplanmıştır</div>
        </body></html>`;
    }

    function exportCSV() {
        if (!state.analysis) { showToast('Dışa aktarılacak veri yok.'); return; }

        const headers = ['Marka', 'URL', 'Performans', 'Erişilebilirlik', 'SEO', 'En İyi Uyg.', 'LCP', 'CLS', 'Chat Widget', 'Sosyal Kanıt Sayısı', 'Güven Sinyali Sayısı', 'Form Sayısı', 'CTA Sayısı', 'Fiyatlandırma Var mı', 'Pazarlama Araç Sayısı', 'Reklam Pikseli Var mı'];
        const rows = state.analysis.map(d => [
            d.name, d.url,
            d.ux?.performance || '-', d.ux?.accessibility || '-', d.ux?.seo || '-', d.ux?.bestPractices || '-',
            d.ux?.coreWebVitals?.lcp || '-', d.ux?.coreWebVitals?.cls || '-',
            d.cx?.hasChat ? 'Evet' : 'Hayır',
            d.cx?.socialProofSignals?.length || 0,
            d.cx?.trustSignals?.length || 0,
            d.funnel?.formCount || 0,
            d.funnel?.ctaTexts?.length || 0,
            d.funnel?.hasPricing ? 'Evet' : 'Hayır',
            d.marketing?.totalTools || 0,
            d.marketing?.hasAdPixels ? 'Evet' : 'Hayır'
        ]);

        let csv = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => r.join(',')).join('\n');

        if (state.roadmap && state.roadmap.length) {
            csv += '\n\nYOL HARİTASI\nGörev,Öncelik,Etki,Dayanak\n';
            csv += state.roadmap.map(i => `"${i.task}",${i.priority},"${i.impact}","${i.evidence || i.reason || ''}"`).join('\n');
        }

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nexanalytix-rapor-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('CSV başarıyla dışa aktarıldı.');
    }

    // ─── Olay Dinleyicileri ─────────────────────────
    startBtn.addEventListener('click', performAnalysis);

    saveBtn.addEventListener('click', () => {
        state.config.provider = providerSelect.value;
        state.config.endpoint = document.getElementById('api-endpoint').value;
        state.config.apiKey = document.getElementById('api-key').value;
        state.config.model = modelInput.value;
        localStorage.setItem('nex_analytix_config', JSON.stringify(state.config));

        const status = document.getElementById('settings-status');
        status.textContent = '✓ Yapılandırma kaydedildi';
        status.className = 'settings-status visible';
        setTimeout(() => status.className = 'settings-status', 2000);
        showToast('Yapılandırma kaydedildi.');
    });

    document.querySelectorAll('.tab-btn').forEach(tab => {
        tab.addEventListener('click', (e) => {
            document.querySelectorAll('.tab-btn').forEach(t => t.classList.remove('active'));
            e.target.classList.add('active');
            renderResults(e.target.dataset.tab);
        });
    });

    // ─── Bildirim ───────────────────────────────────
    function showToast(msg, duration = 3500) {
        toast.textContent = msg;
        toast.classList.remove('hidden');
        toast.classList.add('visible');
        setTimeout(() => {
            toast.classList.remove('visible');
            setTimeout(() => toast.classList.add('hidden'), 300);
        }, duration);
    }

    // ─── PageSpeed Key ─────────────────────────────
    const psKeyInput = document.getElementById('pagespeed-key');
    const psKeySaveBtn = document.getElementById('save-pagespeed-key');
    psKeyInput.value = localStorage.getItem('nex_pagespeed_key') || '';
    psKeySaveBtn.addEventListener('click', () => {
        const key = psKeyInput.value.trim();
        if (key) {
            localStorage.setItem('nex_pagespeed_key', key);
        } else {
            localStorage.removeItem('nex_pagespeed_key');
        }
        showToast('PageSpeed API anahtarı kaydedildi.');
    });

    // ─── Başlangıç ─────────────────────────────────
    providerSelect.value = state.config.provider || 'openai';
    document.getElementById('api-endpoint').value = state.config.endpoint || '';
    document.getElementById('api-key').value = state.config.apiKey || '';
    modelInput.value = state.config.model || 'gpt-4o';
    customEndpointGroup.style.display = state.config.provider === 'custom' ? 'block' : 'none';
});
