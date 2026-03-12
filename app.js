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
                const results = await fetchAIAnalysis(sourceUrl, competitorUrls);
                state.analysis = results.analysis;
                state.roadmap = results.roadmap;
            } else {
                // Fallback to mock data
                await new Promise(r => setTimeout(r, 2000));
                state.analysis = generateMockData(sourceUrl, competitorUrls);
                state.roadmap = [
                    { task: 'Add real API key for expert diagnosis', priority: 'HIGH', impact: '100% Insight Boost', reason: 'Mock data is placeholder' }
                ];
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
        const prompt = `You are a world-class SaaS Strategy Consultant & Growth Engineer. 
Analyze the following websites using frameworks like JTBD (Jobs-to-be-Done) for UX and AARRR metrics for Funnels.

WEBSITES TO ANALYZE:
${allBrands.map((url, i) => `${i === 0 ? 'SOURCE (YOUR CLIENT)' : 'COMPETITOR'}: ${url}`).join('\n')}

DIAGNOSTIC REQUIREMENTS:
1. EVIDENCE-BASED UX: For each brand, identify specific UI elements or copy that helps or hurts conversion.
2. FUNNEL FRICTION: Pinpoint exact steps where users might drop off based on standard SaaS flows.
3. MARKETING EDGE: Estimate their primary growth handle (SEO, Paid, Viral, etc.).
4. ACTIONABLE ROADMAP (ONLY FOR SOURCE): Provide 3-5 specific, high-impact tasks to fix leaks and outperform competitors.

Provide the output in this EXACT JSON structure:
{
  "analyses": [
    {
      "name": "Brand Name",
      "url": "URL",
      "ux": { "score": 85, "pros": ["Evidence 1", "Evidence 2"], "cons": ["Evidence 1"] },
      "cx": { "score": 80, "nps_proxy": "High/Med/Low", "strategy": "Explain their psychological hook" },
      "funnel": { "steps": ["Landing", "Pricing", "Checkout"], "dropoff": "25%", "strength": "Evidence-based strength" },
      "marketing": { "traffic": "Est. vol", "channels": ["SEO (40%)", "Ads (30%)"], "ad_spend": "Est. Spend" }
    }
  ],
  "roadmap": [
    {
      "task": "Specific fix/improvement",
      "priority": "HIGH/MID/LOW",
      "impact": "Expected % improvement in conversion/growth",
      "reason": "Why this beats the competitor's approach"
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
            const results = {};
            
            // Extract analyses
            if (parsed.analyses) results.analysis = parsed.analyses;
            else if (parsed.analysis) results.analysis = parsed.analysis;
            else if (Array.isArray(parsed)) results.analysis = parsed;
            
            // Extract roadmap
            if (parsed.roadmap) results.roadmap = parsed.roadmap;
            
            return results;
        } catch (e) {
            console.warn('JSON parsing error', e);
            throw new Error('AI Response structure invalid');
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
        
        // Toggle roadmap visibility
        const roadmapContainer = document.getElementById('action-roadmap');
        roadmapContainer.classList.toggle('hidden', category !== 'roadmap');
        resultsContainer.classList.toggle('hidden', category === 'roadmap');

        if (category === 'roadmap') {
            renderRoadmap();
            return;
        }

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

    function renderRoadmap() {
        const roadmapItems = document.getElementById('roadmap-items');
        roadmapItems.innerHTML = '';
        
        if (!state.roadmap) return;

        state.roadmap.forEach(item => {
            const div = document.createElement('div');
            div.className = 'roadmap-item';
            div.innerHTML = `
                <span class="priority-badge priority-${item.priority.toLowerCase()}">${item.priority}</span>
                <h4 style="margin-bottom: 0.5rem">${item.task}</h4>
                <p style="font-size: 0.9rem; color: var(--text-muted)">${item.reason}</p>
                <div class="roadmap-impact">Target ROI: ${item.impact}</div>
            `;
            roadmapItems.appendChild(div);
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
