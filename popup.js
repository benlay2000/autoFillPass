document.addEventListener('DOMContentLoaded', async () => {
    const autoFillToggle = document.getElementById('autoFillToggle');
    const freeeToggle = document.getElementById('freeeToggle');
    const awsToggle = document.getElementById('awsToggle');
    const kintoneToggle = document.getElementById('kintoneToggle');
    const siteList = document.getElementById('siteList');
    const addSiteBtn = document.getElementById('addSiteBtn');

    let autoLoginSites = [];

    // 保存された設定を読み込む
    chrome.storage.local.get([
        'autoFillEnabled',
        'freeeAutoFillEnabled',
        'awsAutoFillEnabled',
        'kintoneAutoFillEnabled',
        'autoLoginSites'
    ], (result) => {
        autoFillToggle.checked = result.autoFillEnabled !== false;
        freeeToggle.checked = result.freeeAutoFillEnabled !== false;
        awsToggle.checked = result.awsAutoFillEnabled !== false;
        kintoneToggle.checked = result.kintoneAutoFillEnabled !== false;
        autoLoginSites = result.autoLoginSites || [];
        renderSites();
    });

    // 自動入力スイッチ
    autoFillToggle.addEventListener('change', () => {
        chrome.storage.local.set({ autoFillEnabled: autoFillToggle.checked });
    });

    // Freee 自動ログインスイッチ
    freeeToggle.addEventListener('change', () => {
        chrome.storage.local.set({ freeeAutoFillEnabled: freeeToggle.checked });
    });

    // AWS 自動ログインスイッチ
    awsToggle.addEventListener('change', () => {
        chrome.storage.local.set({ awsAutoFillEnabled: awsToggle.checked });
    });

    // kintone 自動ログインスイッチ
    kintoneToggle.addEventListener('change', () => {
        chrome.storage.local.set({ kintoneAutoFillEnabled: kintoneToggle.checked });
    });

    // ===== 自動ログインサイト管理 =====
    function escapeHtml(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    function renderSites() {
        if (autoLoginSites.length === 0) {
            siteList.innerHTML = '<div class="empty-ptk">サイトがありません。下のボタンをクリックして追加してください</div>';
            return;
        }

        siteList.innerHTML = '';
        autoLoginSites.forEach((site, index) => {
            const item = document.createElement('div');
            item.className = 'site-item';
            item.innerHTML = `
                <div class="site-header">
                    <span class="site-name-display" data-toggle="${index}">${escapeHtml(site.name || '(名称未設定)')}</span>
                    <div class="site-actions">
                        <label class="mini-toggle-switch">
                            <input type="checkbox" class="site-enabled" ${site.enabled !== false ? 'checked' : ''} data-index="${index}">
                            <span class="mini-slider"></span>
                        </label>
                        <button class="btn-edit" data-toggle="${index}">編集</button>
                        <button class="btn-delete" data-delete="${index}">削除</button>
                    </div>
                </div>
                <div class="site-form" id="siteForm${index}">
                    <div class="form-label">サイト名</div>
                    <input type="text" class="f-name" placeholder="例: Onamae" value="${escapeHtml(site.name)}">
                    <div class="form-label">URL マッチ（複数はカンマ区切り）</div>
                    <input type="text" class="f-url" placeholder="例: onamae.com/navi/login" value="${escapeHtml(site.urlPattern)}">
                    <div class="form-label">ユーザー名 / メールアドレス（空欄可）</div>
                    <input type="text" class="f-user" placeholder="" value="${escapeHtml(site.username)}">
                    <div class="form-label">パスワード（空欄可）</div>
                    <input type="password" class="f-pass" placeholder="" value="${escapeHtml(site.password)}">
                    <div class="form-label">二段階認証</div>
                    <div class="radio-group">
                        <label><input type="radio" name="tf${index}" value="none" ${site.twoFactorType === 'none' || !site.twoFactorType ? 'checked' : ''}>なし</label>
                        <label><input type="radio" name="tf${index}" value="email" ${site.twoFactorType === 'email' ? 'checked' : ''}>Email</label>
                        <label><input type="radio" name="tf${index}" value="totp" ${site.twoFactorType === 'totp' ? 'checked' : ''}>Secret Key</label>
                    </div>
                    <div class="conditional-field ${site.twoFactorType === 'email' ? 'show' : ''}" id="emailField${index}">
                        <div class="form-label">メール送信者アドレス</div>
                        <input type="text" class="f-sender" placeholder="noreply@example.com" value="${escapeHtml(site.emailSender)}">
                    </div>
                    <div class="conditional-field ${site.twoFactorType === 'totp' ? 'show' : ''}" id="totpField${index}">
                        <div class="form-label">Secret Key (Base32)</div>
                        <input type="text" class="f-secret" placeholder="JBSWY3DPEHPK3PXP" value="${escapeHtml(site.otpSecret)}">
                    </div>
                    <div class="form-buttons">
                        <button class="btn-save" data-save="${index}">保存</button>
                        <button class="btn-cancel" data-cancel="${index}">キャンセル</button>
                    </div>
                </div>
            `;
            siteList.appendChild(item);
        });

        attachSiteHandlers();
    }

    function attachSiteHandlers() {
        // スイッチ
        siteList.querySelectorAll('.site-enabled').forEach(cb => {
            cb.addEventListener('change', (e) => {
                const i = parseInt(e.target.dataset.index);
                autoLoginSites[i].enabled = e.target.checked;
                saveSites();
            });
        });

        // 編集フォームの切り替え
        siteList.querySelectorAll('[data-toggle]').forEach(el => {
            el.addEventListener('click', (e) => {
                const i = e.target.dataset.toggle;
                const form = document.getElementById(`siteForm${i}`);
                if (form) form.classList.toggle('open');
            });
        });

        // 削除
        siteList.querySelectorAll('[data-delete]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const i = parseInt(e.target.dataset.delete);
                if (confirm(`「${autoLoginSites[i].name || 'このサイト'}」を削除してもよろしいですか？`)) {
                    autoLoginSites.splice(i, 1);
                    saveSites();
                    renderSites();
                }
            });
        });

        // 二段階認証タイプの切り替え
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

        // キャンセル
        siteList.querySelectorAll('[data-cancel]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const i = e.target.dataset.cancel;
                const form = document.getElementById(`siteForm${i}`);
                if (form) form.classList.remove('open');
                // 新規追加した空のサイトの場合は削除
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
        // 新規追加項目のフォームを自動的に開く
        const newIndex = autoLoginSites.length - 1;
        setTimeout(() => {
            const form = document.getElementById(`siteForm${newIndex}`);
            if (form) form.classList.add('open');
        }, 50);
    });
});