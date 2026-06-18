document.addEventListener('DOMContentLoaded', async () => {
    const autoFillToggle = document.getElementById('autoFillToggle');
    const ptkToggle = document.getElementById('ptkToggle');
    const freeeToggle = document.getElementById('freeeToggle');
    const awsToggle = document.getElementById('awsToggle');
    const kintoneToggle = document.getElementById('kintoneToggle');
    const ptkConfigList = document.getElementById('ptkConfigList');
    const addPtkBtn = document.getElementById('addPtkBtn');
    const siteList = document.getElementById('siteList');
    const addSiteBtn = document.getElementById('addSiteBtn');

    let ptkConfigs = [];
    let autoLoginSites = [];

    // 加载保存的设置
    chrome.storage.local.get([
        'autoFillEnabled',
        'ptkEnabled',
        'freeeAutoFillEnabled',
        'awsAutoFillEnabled',
        'kintoneAutoFillEnabled',
        'ptkConfigs',
        'autoLoginSites'
    ], (result) => {
        autoFillToggle.checked = result.autoFillEnabled !== false;
        ptkToggle.checked = result.ptkEnabled !== false;
        freeeToggle.checked = result.freeeAutoFillEnabled !== false;
        awsToggle.checked = result.awsAutoFillEnabled !== false;
        kintoneToggle.checked = result.kintoneAutoFillEnabled !== false;
        ptkConfigs = result.ptkConfigs || [];
        autoLoginSites = result.autoLoginSites || [];
        renderPtkConfigs();
        renderSites();
    });

    // 自动填充开关
    autoFillToggle.addEventListener('change', () => {
        chrome.storage.local.set({ autoFillEnabled: autoFillToggle.checked });
    });

    // PTK开关
    ptkToggle.addEventListener('change', () => {
        chrome.storage.local.set({ ptkEnabled: ptkToggle.checked });
    });

    // Freee自动登录开关
    freeeToggle.addEventListener('change', () => {
        chrome.storage.local.set({ freeeAutoFillEnabled: freeeToggle.checked });
    });

    // AWS自动登录开关
    awsToggle.addEventListener('change', () => {
        chrome.storage.local.set({ awsAutoFillEnabled: awsToggle.checked });
    });

    // kintone自动登录开关
    kintoneToggle.addEventListener('change', () => {
        chrome.storage.local.set({ kintoneAutoFillEnabled: kintoneToggle.checked });
    });

    // PTK配置管理函数
    function renderPtkConfigs() {
        if (ptkConfigs.length === 0) {
            ptkConfigList.innerHTML = '<div class="empty-ptk">暂无 PTK 配置，点击下方按钮添加</div>';
            return;
        }

        ptkConfigList.innerHTML = '';
        ptkConfigs.forEach((config, index) => {
            const ptkItem = document.createElement('div');
            ptkItem.className = 'ptk-item';

            ptkItem.innerHTML = `
                <div class="ptk-label">域名</div>
                <input type="text" class="ptk-domain" value="${config.domain || ''}" placeholder="例如: www.example.com" data-index="${index}">
                <div class="ptk-label">PTK 值</div>
                <input type="text" class="ptk-value" value="${config.ptkValue || ''}" placeholder="输入 PTK 参数值" data-index="${index}">
                <div class="ptk-item-controls">
                    <div class="ptk-item-toggle">
                        <span>启用</span>
                        <label class="mini-toggle-switch">
                            <input type="checkbox" class="ptk-enabled" ${config.enabled ? 'checked' : ''} data-index="${index}">
                            <span class="mini-slider"></span>
                        </label>
                    </div>
                    <button class="btn-delete" data-index="${index}">删除</button>
                </div>
            `;

            ptkConfigList.appendChild(ptkItem);
        });

        // 添加事件监听器
        document.querySelectorAll('.ptk-domain').forEach(input => {
            input.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index);
                ptkConfigs[index].domain = e.target.value.trim();
                savePtkConfigs();
            });
        });

        document.querySelectorAll('.ptk-value').forEach(input => {
            input.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index);
                ptkConfigs[index].ptkValue = e.target.value.trim();
                savePtkConfigs();
            });
        });

        document.querySelectorAll('.ptk-enabled').forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                const index = parseInt(e.target.dataset.index);
                ptkConfigs[index].enabled = e.target.checked;
                savePtkConfigs();
            });
        });

        document.querySelectorAll('.btn-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = parseInt(e.target.dataset.index);
                if (confirm('确定要删除这个 PTK 配置吗？')) {
                    ptkConfigs.splice(index, 1);
                    savePtkConfigs();
                    renderPtkConfigs();
                }
            });
        });
    }

    function savePtkConfigs() {
        chrome.storage.local.set({ ptkConfigs: ptkConfigs });
    }

    // 添加新配置按钮
    addPtkBtn.addEventListener('click', () => {
        ptkConfigs.push({
            domain: '',
            ptkValue: '',
            enabled: true
        });
        savePtkConfigs();
        renderPtkConfigs();
    });

    // ===== 自动登录网站管理 =====
    function escapeHtml(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    function renderSites() {
        if (autoLoginSites.length === 0) {
            siteList.innerHTML = '<div class="empty-ptk">暂无网站，点击下方按钮添加</div>';
            return;
        }

        siteList.innerHTML = '';
        autoLoginSites.forEach((site, index) => {
            const item = document.createElement('div');
            item.className = 'site-item';
            item.innerHTML = `
                <div class="site-header">
                    <span class="site-name-display" data-toggle="${index}">${escapeHtml(site.name || '(未命名)')}</span>
                    <div class="site-actions">
                        <label class="mini-toggle-switch">
                            <input type="checkbox" class="site-enabled" ${site.enabled !== false ? 'checked' : ''} data-index="${index}">
                            <span class="mini-slider"></span>
                        </label>
                        <button class="btn-edit" data-toggle="${index}">编辑</button>
                        <button class="btn-delete" data-delete="${index}">删除</button>
                    </div>
                </div>
                <div class="site-form" id="siteForm${index}">
                    <div class="form-label">网站名称</div>
                    <input type="text" class="f-name" placeholder="例: Onamae" value="${escapeHtml(site.name)}">
                    <div class="form-label">URL 匹配（多个用逗号分隔）</div>
                    <input type="text" class="f-url" placeholder="例: onamae.com/navi/login" value="${escapeHtml(site.urlPattern)}">
                    <div class="form-label">用户名 / 邮箱（可留空）</div>
                    <input type="text" class="f-user" placeholder="" value="${escapeHtml(site.username)}">
                    <div class="form-label">密码（可留空）</div>
                    <input type="password" class="f-pass" placeholder="" value="${escapeHtml(site.password)}">
                    <div class="form-label">二段验证</div>
                    <div class="radio-group">
                        <label><input type="radio" name="tf${index}" value="none" ${site.twoFactorType === 'none' || !site.twoFactorType ? 'checked' : ''}>无</label>
                        <label><input type="radio" name="tf${index}" value="email" ${site.twoFactorType === 'email' ? 'checked' : ''}>Email</label>
                        <label><input type="radio" name="tf${index}" value="totp" ${site.twoFactorType === 'totp' ? 'checked' : ''}>Secret Key</label>
                    </div>
                    <div class="conditional-field ${site.twoFactorType === 'email' ? 'show' : ''}" id="emailField${index}">
                        <div class="form-label">邮件发送者地址</div>
                        <input type="text" class="f-sender" placeholder="noreply@example.com" value="${escapeHtml(site.emailSender)}">
                    </div>
                    <div class="conditional-field ${site.twoFactorType === 'totp' ? 'show' : ''}" id="totpField${index}">
                        <div class="form-label">Secret Key (Base32)</div>
                        <input type="text" class="f-secret" placeholder="JBSWY3DPEHPK3PXP" value="${escapeHtml(site.otpSecret)}">
                    </div>
                    <div class="form-buttons">
                        <button class="btn-save" data-save="${index}">保存</button>
                        <button class="btn-cancel" data-cancel="${index}">取消</button>
                    </div>
                </div>
            `;
            siteList.appendChild(item);
        });

        attachSiteHandlers();
    }

    function attachSiteHandlers() {
        // 开关
        siteList.querySelectorAll('.site-enabled').forEach(cb => {
            cb.addEventListener('change', (e) => {
                const i = parseInt(e.target.dataset.index);
                autoLoginSites[i].enabled = e.target.checked;
                saveSites();
            });
        });

        // 切换编辑表单
        siteList.querySelectorAll('[data-toggle]').forEach(el => {
            el.addEventListener('click', (e) => {
                const i = e.target.dataset.toggle;
                const form = document.getElementById(`siteForm${i}`);
                if (form) form.classList.toggle('open');
            });
        });

        // 删除
        siteList.querySelectorAll('[data-delete]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const i = parseInt(e.target.dataset.delete);
                if (confirm(`确定要删除"${autoLoginSites[i].name || '此网站'}"吗？`)) {
                    autoLoginSites.splice(i, 1);
                    saveSites();
                    renderSites();
                }
            });
        });

        // 二段验证类型切换
        siteList.querySelectorAll('input[type="radio"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                const name = e.target.name;
                const i = name.replace('tf', '');
                const value = e.target.value;
                const emailField = document.getElementById(`emailField${i}`);
                const totpField = document.getElementById(`totpField${i}`);
                if (emailField) emailField.classList.toggle('show', value === 'email');
                if (totpField) totpField.classList.toggle('show', value === 'totp');
            });
        });

        // 保存
        siteList.querySelectorAll('[data-save]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const i = parseInt(e.target.dataset.save);
                const form = document.getElementById(`siteForm${i}`);
                const tfType = form.querySelector(`input[name="tf${i}"]:checked`)?.value || 'none';
                autoLoginSites[i] = {
                    ...autoLoginSites[i],
                    name: form.querySelector('.f-name').value.trim(),
                    urlPattern: form.querySelector('.f-url').value.trim(),
                    username: form.querySelector('.f-user').value,
                    password: form.querySelector('.f-pass').value,
                    twoFactorType: tfType,
                    emailSender: tfType === 'email' ? form.querySelector('.f-sender').value.trim() : '',
                    otpSecret: tfType === 'totp' ? form.querySelector('.f-secret').value.trim().replace(/\s/g, '') : ''
                };
                saveSites();
                renderSites();
            });
        });

        // 取消
        siteList.querySelectorAll('[data-cancel]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const i = e.target.dataset.cancel;
                const form = document.getElementById(`siteForm${i}`);
                if (form) form.classList.remove('open');
                // 如果是新增的空网站，删除
                if (!autoLoginSites[i].name && !autoLoginSites[i].urlPattern) {
                    autoLoginSites.splice(parseInt(i), 1);
                    saveSites();
                    renderSites();
                }
            });
        });
    }

    function saveSites() {
        chrome.storage.local.set({ autoLoginSites: autoLoginSites });
    }

    addSiteBtn.addEventListener('click', () => {
        autoLoginSites.push({
            id: 'site-' + Date.now(),
            name: '',
            enabled: true,
            urlPattern: '',
            username: '',
            password: '',
            twoFactorType: 'none',
            emailSender: '',
            otpSecret: ''
        });
        saveSites();
        renderSites();
        // 自动打开新增项的表单
        const newIndex = autoLoginSites.length - 1;
        setTimeout(() => {
            const form = document.getElementById(`siteForm${newIndex}`);
            if (form) form.classList.add('open');
        }, 50);
    });
});