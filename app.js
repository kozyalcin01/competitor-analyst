document.addEventListener('DOMContentLoaded', () => {
    // State Management
    const state = {
        currentView: 'home',
        config: JSON.parse(localStorage.getItem('nex_analytix_config')) || {
            endpoint: 'https://api.openai.com/v1/chat/completions',
            apiKey: ''
        },
        analysis: null,
        isAnalyzing: false
    };

    // UI Elements
    const views = document.querySelectorAll('.view');
    const navBtns = document.querySelectorAll('.nav-btn');
    const startBtn = document.getElementById('start-analysis');
    const saveBtn = document.getElementById('save-settings');
    const resultsContainer = document.getElementById('dashboard-results');
    const toast = document.getElementById('toast');

    // Navigation Logic
    function switchView(viewId) {
        state.currentView = viewId;
        views.forEach(v => v.classList.remove('active'));
        navBtns.forEach(b => {
            b.classList.toggle('active', b.dataset.view === viewId);
        });
        document.getElementById(`view-${viewId}`).classList.add('active');
        
        if (viewId === 'dashboard' && !state.analysis) {
            renderEmptyDashboard();
        }
    }

    navBtns.forEach(btn => {
        btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // API & Analysis Logic
    async function performAnalysis() {
        const sourceUrl = document.getElementById('source-url').value;
        const competitorUrls = document.getElementById('competitor-urls').value.split(/\s+/).filter(u => u);

        if (!sourceUrl || competitorUrls.length === 0) {
            showToast('Please provide both your URL and at least one competitor.');
            return;
        }

        state.isAnalyzing = true;
        switchView('dashboard');
        renderLoading();

        try {
            if (state.config.apiKey) {
                state.analysis = await fetchAIAnalysis(sourceUrl, competitorUrls);
            } else {
                // Fallback to mock data with a warning
                await new Promise(r => setTimeout(r, 2000));
                state.analysis = generateMockData(sourceUrl, competitorUrls);
                showToast('Using mock data. Configure API Key for real results.', 5000);
            }
            renderResults('overview');
        } catch (error) {
            console.error(error);
            showToast('Analysis failed. Check your API settings or network.');
            renderEmptyDashboard();
        } finally {
            state.isAnalyzing = false;
        }
    }

    async function fetchAIAnalysis(source, competitors) {
        const allBrands = [source, ...competitors];
        const prompt = `You are a world-class Startup & SaaS Strategist. 
Analyze the following websites across UX, CX, Funnel, and Marketing performance:
${allBrands.map((url, i) => `${i === 0 ? 'SOURCE' : 'COMPETITOR'}: ${url}`).join('\n')}

INSTRUCTIONS:
1. You MUST provide a separate analysis object for EVERY URL listed above. 
2. Be critical and specific. Do not use generic praise.
3. For UX: provide a numeric score (0-100) and specific pros/cons.
4. For Funnel: identify specific landing, pricing, and checkout patterns.
5. Provide the output in this EXACT JSON structure:
{
  "analyses": [
    {
      "name": "Brand Name",
      "url": "URL",
      "ux": { "score": 85, "pros": ["item 1", "item 2"], "cons": ["item 1"] },
      "cx": { "score": 80, "nps_proxy": "High/Med/Low", "strategy": "Concise cx strategy description" },
      "funnel": { "steps": ["Landing", "Pricing", "Checkout"], "dropoff": "25%", "strength": "Key funnel strength" },
      "marketing": { "traffic": "Est. volume", "channels": ["SEO (40%)", "Ads (30%)"], "ad_spend": "Est. Spend" }
    }
  ]
}`;

        const response = await fetch(state.config.endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.config.apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4o',
                messages: [{ role: 'user', content: prompt }],
                response_format: { type: "json_object" }
            })
        });

        if (!response.ok) throw new Error('API request failed');
        const data = await response.json();
        const content = data.choices[0].message.content;
        
        // Handle various API return formats
        try {
            const parsed = JSON.parse(content);
            // Check for common wrapper keys (analyses, analysis, data)
            if (parsed.analyses && Array.isArray(parsed.analyses)) return parsed.analyses;
            if (parsed.analysis && Array.isArray(parsed.analysis)) return parsed.analysis;
            if (parsed.data && Array.isArray(parsed.data)) return parsed.data;
            if (Array.isArray(parsed)) return parsed;
            
            return [parsed]; // Fallback as a single-element array
        } catch (e) {
            console.warn('Primary JSON parse failed, attempting regex extraction', e);
            const jsonMatch = content.match(/\[[\s\S]*\]/);
            if (jsonMatch) return JSON.parse(jsonMatch[0]);
            throw new Error('Could not parse AI response as JSON');
        }
    }

    function generateMockData(source, competitors) {
        const brands = [source, ...competitors];
        return brands.map(brand => ({
            name: brand.replace(/https?:\/\/(www\.)?/, '').split('.')[0],
            url: brand,
            ux: {
                score: Math.floor(70 + Math.random() * 25),
                pros: ['Minimalist layout', 'Fast LCP', 'Intuitive nav'],
                cons: ['Contrast issues in footer', 'Missing ARIA labels']
            },
            cx: {
                score: Math.floor(65 + Math.random() * 30),
                nps_proxy: 'High',
                strategy: 'Aggressive retargeting and strong social proof.'
            },
            funnel: {
                steps: ['Landing', 'Pricing', 'Checkout'],
                dropoff: '24%',
                strength: brand === source ? 'High conversion on Mobile' : 'Strong Enterprise landing'
            },
            marketing: {
                traffic: Math.floor(100 + Math.random() * 900) + 'K/mo',
                channels: ['Direct 40%', 'Search 35%', 'Social 25%'],
                ad_spend: 'Estimated $' + Math.floor(5 + Math.random() * 15) + 'K/mo'
            }
        }));
    }

    // Rendering Logic
    function renderLoading() {
        resultsContainer.innerHTML = `
            <div class="loading-state">
                <div class="spinner"></div>
                <p>Establishing neural connection to web vectors...</p>
                <small style="color: var(--text-muted)">Deconstructing UI components and funnel logic</small>
            </div>
        `;
    }

    function renderEmptyDashboard() {
        resultsContainer.innerHTML = `
            <div class="loading-state">
                <h3>No Intelligence Data</h3>
                <p>Initiate an analysis from the home screen to see results.</p>
                <button class="btn-secondary" onclick="document.querySelector('[data-view=home]').click()" style="margin-top: 1rem">Go to Analyzer</button>
            </div>
        `;
    }

    function renderResults(category) {
        if (!state.analysis) return;
        
        resultsContainer.innerHTML = '';
        state.analysis.forEach(data => {
            const card = document.createElement('div');
            card.className = 'analysis-card glass-card';
            
            let content = `
                <div class="score-badge">${data.name.toUpperCase()}</div>
                <h3 style="margin-bottom: 1rem">${data.url}</h3>
            `;

            if (category === 'overview' || category === 'ux') {
                content += `
                    <div class="result-section">
                        <label class="section-label">UX SCORE</label>
                        <div class="score-value">${data.ux.score}%</div>
                        <ul class="pros-cons">
                            ${data.ux.pros.map(p => `<li class="pro">${p}</li>`).join('')}
                            ${data.ux.cons.map(c => `<li class="con">${c}</li>`).join('')}
                        </ul>
                    </div>
                `;
            }

            if (category === 'cx') {
                content += `
                    <div class="result-section">
                        <label class="section-label">CX SENTIMENT</label>
                        <div class="sentiment-badge">${data.cx.nps_proxy} Efficiency</div>
                        <p class="strategy-text">${data.cx.strategy}</p>
                    </div>
                `;
            }

            if (category === 'funnel') {
                content += `
                    <div class="result-section">
                        <label class="section-label">FUNNEL EFFICIENCY</label>
                        <div class="funnel-viz">
                            ${data.funnel.steps.map((step, i) => `
                                <div class="funnel-step">
                                    <span>${step}</span>
                                    ${i < data.funnel.steps.length - 1 ? '<div class="arrow">↓</div>' : ''}
                                </div>
                            `).join('')}
                        </div>
                        <p class="dropoff-text">Drop-off: <span style="color: #f87171">${data.funnel.dropoff}</span></p>
                        <p class="strength-text">${data.funnel.strength}</p>
                    </div>
                `;
            }

            if (category === 'marketing') {
                content += `
                    <div class="result-section">
                        <label class="section-label">MARKETING FOOTPRINT</label>
                        <div class="marketing-stats">
                            <div class="stat-item">
                                <span class="stat-label">Volume</span>
                                <span class="stat-value">${data.marketing.traffic}</span>
                            </div>
                            <div class="stat-item">
                                <span class="stat-label">Ad Spend</span>
                                <span class="stat-value">${data.marketing.ad_spend}</span>
                            </div>
                        </div>
                        <div class="channel-tags">
                            ${data.marketing.channels.map(c => `<span class="channel-tag">${c}</span>`).join('')}
                        </div>
                    </div>
                `;
            }

            // More categories would be added here...

            card.innerHTML = content;
            resultsContainer.appendChild(card);
        });
    }

    // Event Listeners
    startBtn.addEventListener('click', performAnalysis);
    
    saveBtn.addEventListener('click', () => {
        state.config.endpoint = document.getElementById('api-endpoint').value;
        state.config.apiKey = document.getElementById('api-key').value;
        localStorage.setItem('nex_analytix_config', JSON.stringify(state.config));
        showToast('Configuration saved successfully.');
    });

    // Tab Logic
    document.querySelectorAll('.tab-btn').forEach(tab => {
        tab.addEventListener('click', (e) => {
            document.querySelectorAll('.tab-btn').forEach(t => t.classList.remove('active'));
            e.target.classList.add('active');
            renderResults(e.target.dataset.tab);
        });
    });

    // Toast Utility
    function showToast(msg) {
        toast.textContent = msg;
        toast.classList.remove('hidden');
        toast.classList.add('visible');
        setTimeout(() => {
            toast.classList.remove('visible');
            setTimeout(() => toast.classList.add('hidden'), 300);
        }, 3000);
    }

    // Initialize inputs from localStorage
    document.getElementById('api-endpoint').value = state.config.endpoint;
    document.getElementById('api-key').value = state.config.apiKey;
});
