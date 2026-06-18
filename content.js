let isAutoFillEnabled = true;
let isFreeeAutoFillEnabled = true; // Freee自動入力の有効/無効スイッチ
let isAwsAutoFillEnabled = true; // AWS自動入力の有効/無効スイッチ
let isKintoneAutoFillEnabled = true; // kintone自動入力の有効/無効スイッチ
let lastFilledCode = null;
let lastFilledTime = 0;
let makeshopFieldTimer = null;
let cachedCode = null;
let codeCheckCount = 0;
let pageLoadTime = Date.now(); // ページ読み込み時刻を記録

// 新しい統合自動ログインシステムのサイト設定
let autoLoginSites = [];
let activeSite = null; // 現在のページに一致したサイト設定

// Freee設定 - 拡張機能のポップアップ(popup)から入力し、chrome.storage に保存
// ⚠️ ここに実際のパスワード/OTPキーをハードコードしないでください。空のままにし、実行時に storage から読み込みます
let freeeConfig = {
  username: '',  // 拡張機能のポップアップでFreeeのユーザー名を入力
  password: '',  // 拡張機能のポップアップでFreeeのパスワードを入力
  otpSecret: ''  // 拡張機能のポップアップでFreeeのOTPキー (Base32) を入力
};

// AWS設定 - 拡張機能のポップアップ(popup)から入力し、chrome.storage に保存
let awsConfig = {
  accountId: '',  // 拡張機能のポップアップでAWSのアカウントIDを入力
  username: '',   // 拡張機能のポップアップでAWSのユーザー名/メールアドレスを入力
  password: '',   // 拡張機能のポップアップでAWSのパスワードを入力
  otpSecret: ''   // 拡張機能のポップアップでAWSのMFAキー (Base32) を入力
};

// kintone本番環境の設定 (ourvalue.cybozu.com) - 拡張機能のポップアップ(popup)から入力
let kintoneConfig = {
  username: '',
  password: '',
  otpSecret: ''
};

// kintone開発環境の設定 (dev-ourvalue.cybozu.com) - 拡張機能のポップアップ(popup)から入力
let kintoneDevConfig = {
  username: '',
  password: '',
  otpSecret: ''
};

// ストレージ設定を安全に取得する
try {
  chrome.storage.local.get([
    'autoFillEnabled',
    'freeeAutoFillEnabled',
    'freeeUsername',
    'freeePassword',
    'freeeOtpSecret',
    'awsAutoFillEnabled',
    'awsUsername',
    'awsPassword',
    'awsOtpSecret',
    'kintoneAutoFillEnabled',
    'autoLoginSites'
  ], (result) => {
    if (chrome.runtime.lastError) {
      console.log('Error getting storage:', chrome.runtime.lastError);
    } else {
      isAutoFillEnabled = result.autoFillEnabled !== false;
      isFreeeAutoFillEnabled = result.freeeAutoFillEnabled !== false;
      isAwsAutoFillEnabled = result.awsAutoFillEnabled !== false;
      isKintoneAutoFillEnabled = result.kintoneAutoFillEnabled !== false;

      // Freee設定を読み込む - storageに値があればコード内のデフォルト値を上書き
      if (result.freeeUsername) freeeConfig.username = result.freeeUsername;
      if (result.freeePassword) freeeConfig.password = result.freeePassword;
      if (result.freeeOtpSecret) freeeConfig.otpSecret = result.freeeOtpSecret;

      // AWS設定を読み込む - storageに値があればコード内のデフォルト値を上書き
      if (result.awsUsername) awsConfig.username = result.awsUsername;
      if (result.awsPassword) awsConfig.password = result.awsPassword;
      if (result.awsOtpSecret) awsConfig.otpSecret = result.awsOtpSecret;

      // 自動ログインサイトの設定を読み込む
      autoLoginSites = Array.isArray(result.autoLoginSites) ? result.autoLoginSites : [];
      initAutoLoginSystem();
    }
  });
} catch (error) {
  console.log('Extension context invalid during storage access');
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (!checkExtensionContext()) return;

  if (namespace === 'local') {
    if (changes.autoFillEnabled) {
      isAutoFillEnabled = changes.autoFillEnabled.newValue;
    }
    if (changes.freeeAutoFillEnabled) {
      isFreeeAutoFillEnabled = changes.freeeAutoFillEnabled.newValue;
    }
    if (changes.awsAutoFillEnabled) {
      isAwsAutoFillEnabled = changes.awsAutoFillEnabled.newValue;
    }
    if (changes.kintoneAutoFillEnabled) {
      isKintoneAutoFillEnabled = changes.kintoneAutoFillEnabled.newValue;
    }
    if (changes.autoLoginSites) {
      autoLoginSites = Array.isArray(changes.autoLoginSites.newValue) ? changes.autoLoginSites.newValue : [];
      initAutoLoginSystem();
    }
    // Freee設定を更新 - 新しい値が存在する場合のみ更新
    if (changes.freeeUsername && changes.freeeUsername.newValue) {
      freeeConfig.username = changes.freeeUsername.newValue;
    }
    if (changes.freeePassword && changes.freeePassword.newValue) {
      freeeConfig.password = changes.freeePassword.newValue;
    }
    if (changes.freeeOtpSecret && changes.freeeOtpSecret.newValue) {
      freeeConfig.otpSecret = changes.freeeOtpSecret.newValue;
    }
    // AWS設定を更新 - 新しい値が存在する場合のみ更新
    if (changes.awsUsername && changes.awsUsername.newValue) {
      awsConfig.username = changes.awsUsername.newValue;
    }
    if (changes.awsPassword && changes.awsPassword.newValue) {
      awsConfig.password = changes.awsPassword.newValue;
    }
    if (changes.awsOtpSecret && changes.awsOtpSecret.newValue) {
      awsConfig.otpSecret = changes.awsOtpSecret.newValue;
    }
  }
});

// background scriptからの認証コード通知を監視する
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!checkExtensionContext()) return;

  if (request.action === 'newVerificationCode') {
    // Only auto-fill on Makeshop pages
    if (!isMakeshopPage()) {
      sendResponse({ received: false, reason: 'not makeshop page' });
      return;
    }

    const makeshopField = document.getElementById('recoveryOrAuthCode');
    if (makeshopField && !makeshopField.value) {
      fillCodeDirectly(makeshopField, request.code);
    }

    sendResponse({ received: true });
  }
});

function isVerificationCodeField(element) {
  if (element.tagName !== 'INPUT') return false;
  
  // Makeshop専用の認証コード入力欄を検出する
  if (element.id === 'recoveryOrAuthCode') {
    return true;
  }

  // placeholderに「6文字」など認証コード関連のキーワードが含まれるか確認する
  const placeholder = (element.placeholder || '').toLowerCase();
  if (placeholder.includes('6文字') || placeholder.includes('6桁') || 
      placeholder.includes('認証') || placeholder.includes('コード')) {
    return true;
  }
  
  const attributes = [
    element.type,
    element.name,
    element.id,
    element.placeholder,
    element.getAttribute('aria-label'),
    element.className
  ].join(' ').toLowerCase();
  
  const keywords = [
    'code', 'otp', 'verify', 'verification', 'pin', 'token',
    '認証', 'recovery',
    'sms', 'auth', 'factor', '2fa', 'mfa', 'totp'
  ];
  
  const hasKeyword = keywords.some(keyword => attributes.includes(keyword));
  
  const isNumberType = element.type === 'number' || element.type === 'tel' || element.type === 'text';
  const hasMaxLength = element.maxLength === 6 || element.getAttribute('max-length') === '6';
  const hasPattern = /^\d/.test(element.pattern || '');
  
  return hasKeyword || (isNumberType && hasMaxLength) || hasPattern;
}

function findVerificationCodeFields() {
  // 特定のMakeshop認証コード入力欄を優先して探す
  const makeshopField = document.getElementById('recoveryOrAuthCode');
  if (makeshopField && !makeshopField.value) {
    return [makeshopField];
  }
  
  const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"])');
  const codeFields = [];
  
  inputs.forEach(input => {
    if (isVerificationCodeField(input) && !input.value) {
      codeFields.push(input);
    }
  });
  
  const digitInputs = [];
  inputs.forEach(input => {
    if (input.maxLength === 1 && (input.type === 'tel' || input.type === 'number' || input.type === 'text')) {
      digitInputs.push(input);
    }
  });
  
  if (digitInputs.length >= 4 && digitInputs.length <= 6) {
    const parent = digitInputs[0].parentElement;
    const allSiblings = digitInputs.every(input => 
      input.parentElement === parent || input.parentElement.parentElement === parent.parentElement
    );
    
    if (allSiblings) {
      return digitInputs;
    }
  }
  
  return codeFields;
}

function checkExtensionContext() {
  try {
    // chrome.runtimeへのアクセスを試みてコンテキストが有効か確認する
    return chrome.runtime && chrome.runtime.id;
  } catch (error) {
    return false;
  }
}

// Vue/React対応の入力値設定メソッド
function setInputValue(element, value) {
  // 方法1: ネイティブのsetterを使ってフレームワークのインターセプトを回避する
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  )?.set;
  if (nativeSetter) {
    nativeSetter.call(element, value);
  } else {
    element.value = value;
  }

  // Vue 3 / Vuetifyでは通常のEventではなくInputEventが必要
  element.dispatchEvent(new InputEvent('input', {
    bubbles: true,
    data: value,
    inputType: 'insertText'
  }));
  element.dispatchEvent(new Event('change', { bubbles: true }));

  console.log('setInputValue done, element.value is now:', element.value);
}

async function autoFillCode(fields, useCache = false) {
  if (!isAutoFillEnabled) return;
  
  // 拡張機能のコンテキストが有効か確認する
  if (!checkExtensionContext()) {
    console.log('Extension context invalidated, stopping auto-fill');
    return;
  }
  
  const now = Date.now();
  if (now - lastFilledTime < 3000) {
    return;
  }
  
  try {
    let code = null;
    
    // 常に最新の認証コードを取得し、キャッシュは使用しない
    const response = await chrome.runtime.sendMessage({ action: 'getLatestCode' });
    
    console.log('getLatestCode response:', JSON.stringify(response));
    if (response && response.success && response.code) {
      const codeTimestamp = response.code.timestamp;

      // Only use codes that arrived AFTER (or just before) this page loaded
      // 30 second buffer handles timing of: email sent → navigation → page load
      if (codeTimestamp < (pageLoadTime - 30000)) {
        console.log('SKIP old code (from previous login attempt). codeAge vs pageLoad:',
          Math.round((pageLoadTime - codeTimestamp) / 1000), 'seconds older');
        return;
      }

      code = response.code.code;
      cachedCode = {
        code: code,
        timestamp: now,
        fullInfo: response.code
      };
    }

    if (code) {
      if (code === lastFilledCode) {
        return;
      }
      console.log('>>> FILLING code into field:', code);
      
      if (fields.length === 1) {
        setInputValue(fields[0], code);
        highlightField(fields[0], true);

        // Enterキーのリスナーを追加
        addEnterKeySupport(fields[0]);
      } else if (fields.length > 1 && fields.length <= code.length) {
        for (let i = 0; i < fields.length && i < code.length; i++) {
          setInputValue(fields[i], code[i]);
          highlightField(fields[i], true);
        }

        // 最後のフィールドにEnterキー対応を追加
        if (fields.length > 0) {
          addEnterKeySupport(fields[fields.length - 1]);
        }
      }
      
      lastFilledCode = code;
      lastFilledTime = now;
      
      showNotification(`Makeshopの認証コードを入力しました: ${code}`, 'success');

      // フォームを自動送信する
      setTimeout(() => {
        // Auto-submitting form after code fill
        submitForm(fields[0]);
      }, 0);
    }
  } catch (error) {
    if (error.message && error.message.includes('Extension context invalidated')) {
      // Extension was reloaded, content script will stop
      stopAllTimers();
    } else {
      console.error('Auto-fill error:', error);
    }
  }
}

function stopAllTimers() {
  if (makeshopFieldTimer) {
    clearInterval(makeshopFieldTimer);
    makeshopFieldTimer = null;
    // Stopped timer
  }
}

function fillCodeDirectly(field, codeInfo) {
  if (!isAutoFillEnabled || !field) return;
  
  const now = Date.now();
  const code = codeInfo.code;
  const codeTimestamp = codeInfo.timestamp;
  
  // Only use codes that arrived AFTER (or just before) this page loaded
  if (codeTimestamp < (pageLoadTime - 30000)) {
    console.log('Direct fill: SKIP old code from previous login attempt');
    return;
  }
  
  // Filling fresh code directly
  
  // 認証コードを直接入力する（Vue対応の方法を使用）
  setInputValue(field, code);
  highlightField(field, true);

  // Enterキー対応を追加
  addEnterKeySupport(field);

  // 状態を更新する
  lastFilledCode = code;
  lastFilledTime = now;
  
  showNotification(`Makeshopの認証コードを入力しました: ${code}`, 'success');

  // フォームを自動送信する
  setTimeout(() => {
    // Auto-submitting form after code fill
    submitForm(field);
  }, 0);
}

function addEnterKeySupport(field) {
  // リスナーの重複追加を避ける
  if (field.hasAttribute('data-enter-listener')) {
    return;
  }
  
  field.setAttribute('data-enter-listener', 'true');
  
  field.addEventListener('keypress', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      // Enter key pressed in verification field

      // フォームの送信を試みる
      submitForm(field);
    }
  });
  
  // Added Enter key support to field
}

function submitForm(field) {
  const submitButton = Array.from(document.querySelectorAll('button')).find(btn => 
    btn.textContent && btn.textContent.includes('送信') && 
    btn.offsetParent !== null && !btn.disabled
  );
  
  if (submitButton) {
    setTimeout(() => {
      try {
        submitButton.click();
      } catch (e) {
        showNotification('送信ボタンを手動でクリックしてください', 'info');
      }
    }, 300);
  } else {
    showNotification('送信ボタンを手動でクリックしてください', 'info');
  }
}

function findSubmitButton(field) {
  // Looking for submit button
  
  // 提供されたMakeshopのボタン構造に特化した処理
  const makeshopSelectors = [
    'button.v-btn.p-button.p-button-karte', // 完全なクラス名の組み合わせ
    'button[data-v-f84de33f].v-btn.p-button', // data属性付きのボタン
    '.p-button-karte-inner', // 内部要素を取得してから親ボタンを探す
    'button.v-btn:has(.p-button-karte)', // 内部クラスを含むボタン
  ];

  // Trying Makeshop-specific selectors

  // 方法1: 特定のMakeshopボタンを直接探す
  for (const selector of makeshopSelectors) {
    try {
      let buttons;
      if (selector === '.p-button-karte-inner') {
        // 特殊処理: 先に内部要素を探し、その後ボタンを探す
        const innerElements = document.querySelectorAll(selector);
        buttons = Array.from(innerElements).map(el => el.closest('button')).filter(Boolean);
      } else {
        buttons = document.querySelectorAll(selector);
      }
      
      for (const button of buttons) {
        const text = (button.textContent || '').replace(/\s+/g, ' ').trim();
        // Checking button with selector
        
        if (text.includes('送信') && button.offsetParent !== null && !button.disabled) {
          return button;
        }
      }
    } catch (e) {
      // Selector failed
    }
  }
  
  // 方法2: すべてのボタンを探してテキスト内容を確認する
  // Fallback: checking all buttons
  const allButtons = document.querySelectorAll('button, input[type="button"], input[type="submit"]');
  
  for (const button of allButtons) {
    const fullText = button.textContent || button.innerText || button.value || '';
    const cleanText = fullText.replace(/\s+/g, ' ').trim();
    
    if (cleanText.includes('送信') && button.offsetParent !== null && !button.disabled) {
      return button;
    }
  }
  
  // 方法3: 最後の手段 - 表示されている任意のボタンを探す
  // Last resort: looking for any visible button
  for (const button of allButtons) {
    if (button.offsetParent !== null && !button.disabled && button.textContent.trim()) {
      return button;
    }
  }
  
  return null;
}

function highlightField(field, success) {
  const originalBorder = field.style.border;
  field.style.border = success ? '2px solid #4CAF50' : '2px solid #f44336';
  
  setTimeout(() => {
    field.style.border = originalBorder;
  }, 2000);
}

function showNotification(message, type = 'info') {
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    padding: 12px 20px;
    background: ${type === 'success' ? '#4CAF50' : '#2196F3'};
    color: white;
    border-radius: 4px;
    box-shadow: 0 2px 5px rgba(0,0,0,0.2);
    z-index: 999999;
    font-family: Arial, sans-serif;
    font-size: 14px;
    animation: slideIn 0.3s ease;
  `;
  notification.textContent = message;
  
  const style = document.createElement('style');
  style.textContent = `
    @keyframes slideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;
  document.head.appendChild(style);
  
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease';
    setTimeout(() => {
      document.body.removeChild(notification);
    }, 300);
  }, 3000);
}

function observePageChanges() {
  const observer = new MutationObserver((mutations) => {
    let shouldCheck = false;
    
    for (const mutation of mutations) {
      // ノードが追加されたか確認する
      if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // 追加されたノードが入力欄、または入力欄を含むか確認する
            if (node.tagName === 'INPUT' || node.querySelector && node.querySelector('input')) {
              shouldCheck = true;
              break;
            }
          }
        }
      }
      // 属性の変化を確認する（styleの変化で要素が表示されるなど）
      else if (mutation.type === 'attributes') {
        const target = mutation.target;
        if (target.tagName === 'INPUT' || target.querySelector && target.querySelector('input')) {
          shouldCheck = true;
        }
      }
    }
    
    if (shouldCheck) {
      console.log('🔄 Page changed, checking for verification fields');
      setTimeout(() => {
        // 一般的な認証コードフィールドを確認する
        const codeFields = findVerificationCodeFields();
        if (codeFields.length > 0) {
          autoFillCode(codeFields);
        }

        // 特定のMakeshopフィールドも確認する
        const makeshopField = document.getElementById('recoveryOrAuthCode');
        if (makeshopField && !makeshopField.value) {
          // Found new Makeshop field via mutation observer
          autoFillCode([makeshopField]);
        }
      }, 100);
    }
  });
  
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden']
  });
  
  // Page change observer activated
}

// Makeshop関連のページかどうかを確認する
function isMakeshopPage() {
  // 新システムが既に現在のURLを処理している場合、旧Makeshopハンドラはスキップする
  if (findMatchingSite()) {
    return false;
  }

  const url = window.location.href;
  const hostname = window.location.hostname;

  const isMakeshopDomain = hostname.includes('makeshop.jp') || hostname.includes('makeshop.com');
  const hasAuthPath = url.includes('/login') || url.includes('/auth') || url.includes('/verify');
  const hasAuthField = !!document.getElementById('recoveryOrAuthCode');

  return isMakeshopDomain && (hasAuthPath || hasAuthField);
}

// ページが完全に読み込まれた後に起動することを保証する
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', checkAndInitialize);
} else {
  // ページが既に読み込み完了している場合は即座に実行する
  checkAndInitialize();
}

function checkAndInitialize() {
  // ページが完全にレンダリングされるまで少し待つ
  setTimeout(() => {
    if (isMakeshopPage()) {
      // Makeshop page detected, initializing extension
      initializeExtension();
    } else {
      // Not a Makeshop auth page, extension will not activate
    }
  }, 500);
}

function initializeExtension() {
  // Initializing Makeshop auto-fill extension
  console.log('Makeshop auto-fill initialization started');

  // 即座に一度チェックする
  setTimeout(() => {
    // Initial verification field check
    const codeFields = findVerificationCodeFields();
    if (codeFields.length > 0) {
      autoFillCode(codeFields);
    }
  }, 500);

  // Makeshop専用のフィールドチェック
  const checkMakeshopField = () => {
    if (!checkExtensionContext()) {
      // Extension context invalid, stopping timer
      if (makeshopFieldTimer) {
        clearInterval(makeshopFieldTimer);
        makeshopFieldTimer = null;
      }
      return;
    }
    
    codeCheckCount++;
    const makeshopField = document.getElementById('recoveryOrAuthCode');

    console.log(`[Timer #${codeCheckCount}] field found: ${!!makeshopField}, value: "${makeshopField?.value || ''}", URL: ${location.href}`);

    if (makeshopField && !makeshopField.value) {
      console.log('Found empty recoveryOrAuthCode field, auto-filling now');

      // 常に最新の認証コードを取得し、キャッシュは使用しない
      autoFillCode([makeshopField], false);

      // 認証コードの入力に成功した場合、チェック頻度を下げてもよい
      setTimeout(() => {
        if (makeshopField.value && makeshopFieldTimer) {
          clearInterval(makeshopFieldTimer);
          makeshopFieldTimer = setInterval(checkMakeshopField, 5000);
        }
      }, 0);
    } else if (makeshopField && makeshopField.value) {
      console.log('Field already has value:', makeshopField.value);
    }
  };
  
  // 即座に一度チェックする
  // Starting immediate Makeshop field check
  setTimeout(checkMakeshopField, 1000);
  
  // Setup 2-second interval timer
  makeshopFieldTimer = setInterval(checkMakeshopField, 2000);
  
  observePageChanges();
  
  // Extension initialization complete
}

document.addEventListener('focus', (event) => {
  // Only auto-fill on Makeshop pages
  if (!isMakeshopPage()) return;
  if (event.target.tagName === 'INPUT' && isVerificationCodeField(event.target)) {
    autoFillCode([event.target], false);
  }
}, true);

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key === 'V') {
    // Only auto-fill on Makeshop pages
    if (!isMakeshopPage()) return;
    event.preventDefault();
    const codeFields = findVerificationCodeFields();
    if (codeFields.length > 0) {
      autoFillCode(codeFields);
    } else {
      showNotification('認証コードの入力欄が見つかりませんでした', 'info');
    }
  }
});

// ========== 統合自動ログインシステム ==========

// 汎用セレクタ（優先順位順）
const GENERIC_USERNAME_SELECTORS = [
  'input[autocomplete="username"]',
  'input[autocomplete="email"]',
  'input[name="loginId" i]',
  'input[name="login_id" i]',
  'input[name="loginID" i]',
  'input[name="username" i]',
  'input[name="user" i]',
  'input[name="email" i]',
  'input[name="mail" i]',
  'input[name="userid" i]',
  'input[name="account" i]',
  'input[type="email"]'
];

const GENERIC_PASSWORD_SELECTORS = [
  'input[type="password"]',
  'input[autocomplete="current-password"]',
  'input[name="password" i]',
  'input[name="passwd" i]'
];

const GENERIC_CODE_SELECTORS = [
  'input#recoveryOrAuthCode',
  'input#__security_code',
  'input#mfaCode',
  'input[autocomplete="one-time-code"]',
  'input[name*="otp" i]',
  'input[name*="mfa" i]',
  'input[name*="code" i]',
  'input[name*="totp" i]',
  'input[name*="verif" i]',
  'input[inputmode="numeric"][maxlength="6"]',
  'input[maxlength="6"][type="text"]',
  'input[maxlength="6"][type="tel"]',
  'input[maxlength="6"][type="number"]'
];

const SUBMIT_BUTTON_TEXTS = ['ログイン', '送信', '認証', 'サインイン', 'Sign in', 'Sign In', 'Submit', 'Login', 'Log in', 'Next', '次へ', '確認'];

// 現在のURLに一致するサイト設定を探す
function findMatchingSite() {
  const currentUrl = window.location.href;
  for (const site of autoLoginSites) {
    if (!site.enabled) continue;
    const patterns = (site.urlPattern || '').split(',').map(p => p.trim()).filter(Boolean);
    for (const pattern of patterns) {
      if (currentUrl.includes(pattern)) {
        return site;
      }
    }
  }
  return null;
}

// 最初に一致した要素を探す
function querySelectorList(selectors) {
  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    } catch (e) { /* ignore invalid selector */ }
  }
  return null;
}

// 送信ボタンを探す（テキストで照合）
function findSubmitButtonByText(customText) {
  const texts = customText ? [customText, ...SUBMIT_BUTTON_TEXTS] : SUBMIT_BUTTON_TEXTS;
  const buttons = document.querySelectorAll('button, input[type="submit"], input[type="button"]');
  for (const btn of buttons) {
    if (btn.offsetParent === null || btn.disabled) continue;
    const text = (btn.textContent || btn.value || '').replace(/\s+/g, ' ').trim();
    for (const t of texts) {
      if (text.includes(t)) return btn;
    }
  }
  // Fallback: any submit button
  return document.querySelector('button[type="submit"]:not([disabled])');
}

// 統合入力関数（Vue/React対応）
function fillField(element, value) {
  if (!element || element.value === value) return false;
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

// サイトの自動ログインを処理する
const siteState = {
  filledUsername: false,
  filledPassword: false,
  filledCode: false,
  clickedSubmit: false,
  lastCodeSubmit: 0
};

async function processSiteAutoFill() {
  if (!activeSite) return;

  // 1) ユーザー名 + パスワード
  if (activeSite.username && !siteState.filledUsername) {
    const userField = querySelectorList(GENERIC_USERNAME_SELECTORS);
    if (userField && !userField.value) {
      if (fillField(userField, activeSite.username)) {
        siteState.filledUsername = true;
        console.log(`[${activeSite.name}] Username filled`);
      }
    }
  }

  if (activeSite.password && !siteState.filledPassword) {
    const pwField = querySelectorList(GENERIC_PASSWORD_SELECTORS);
    if (pwField && !pwField.value) {
      if (fillField(pwField, activeSite.password)) {
        siteState.filledPassword = true;
        console.log(`[${activeSite.name}] Password filled`);
      }
    }
  }

  // 2) ユーザー名/パスワードを入力し終えたら送信をクリックする（2FAが直接表示される場合を除く）
  const codeField = querySelectorList(GENERIC_CODE_SELECTORS);

  // 認証コードフィールドがなく、パスワードを入力したばかり → ログインを送信する
  if (!codeField && (siteState.filledUsername || siteState.filledPassword) && !siteState.clickedSubmit) {
    const submitBtn = findSubmitButtonByText();
    if (submitBtn) {
      console.log(`[${activeSite.name}] Clicking login submit button`);
      siteState.clickedSubmit = true;
      setTimeout(() => submitBtn.click(), 500);
    }
    return;
  }

  // 3) 2FA認証コードを処理する
  if (codeField && !codeField.value && activeSite.twoFactorType && activeSite.twoFactorType !== 'none') {
    if (siteState.filledCode) return; // 今回は既に入力済み

    let code = null;
    if (activeSite.twoFactorType === 'totp' && activeSite.otpSecret) {
      try {
        const { otp, secondsRemaining } = await window.generateTOTP(activeSite.otpSecret);
        if (secondsRemaining < 3) {
          setTimeout(processSiteAutoFill, (secondsRemaining + 1) * 1000);
          return;
        }
        code = otp;
        console.log(`[${activeSite.name}] Generated TOTP: ${otp}`);
      } catch (e) {
        console.error(`[${activeSite.name}] TOTP error:`, e);
      }
    } else if (activeSite.twoFactorType === 'email' && activeSite.emailSender) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'getLatestCode',
          emailSender: activeSite.emailSender
        });
        if (response && response.success && response.code) {
          const codeTimestamp = response.code.timestamp;
          // ページ読み込み前後のメール認証コードのみを使用する（30秒のバッファ）
          if (codeTimestamp < (pageLoadTime - 30000)) {
            console.log(`[${activeSite.name}] Skip old email code`);
            return;
          }
          code = response.code.code;
          console.log(`[${activeSite.name}] Got email code: ${code}`);
        }
      } catch (e) {
        console.error(`[${activeSite.name}] Email code fetch error:`, e);
      }
    }

    if (code && fillField(codeField, code)) {
      siteState.filledCode = true;
      console.log(`[${activeSite.name}] Code filled: ${code}`);

      // 送信をクリックする（認証コードの送信）
      setTimeout(() => {
        const submitBtn = findSubmitButtonByText();
        if (submitBtn && Date.now() - siteState.lastCodeSubmit > 5000) {
          siteState.lastCodeSubmit = Date.now();
          console.log(`[${activeSite.name}] Submitting code form`);
          submitBtn.click();
        }
      }, 500);
    }
  }
}

function initAutoLoginSystem() {
  if (!isAutoFillEnabled) return;

  activeSite = findMatchingSite();
  if (!activeSite) return;

  console.log(`[AutoLogin] Active site: ${activeSite.name}`);
  // 状態をリセットする
  Object.assign(siteState, {
    filledUsername: false,
    filledPassword: false,
    filledCode: false,
    clickedSubmit: false,
    lastCodeSubmit: 0
  });

  // 即時チェック + 定期チェック + MutationObserver
  const runCheck = () => processSiteAutoFill().catch(e => console.error('AutoLogin error:', e));

  setTimeout(runCheck, 500);
  setInterval(runCheck, 2000);

  if (document.body) {
    const obs = new MutationObserver(() => {
      runCheck();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      const obs = new MutationObserver(() => {
        runCheck();
      });
      obs.observe(document.body, { childList: true, subtree: true });
    });
  }
}

// ========== Freee自動入力機能 ==========

// input要素のネイティブsetterを取得する
const inputValueSetter = Object.getOwnPropertyDescriptor(
  window.HTMLInputElement.prototype,
  'value'
)?.set;

// Freeeログインページの自動入力
async function autoFillFreeeLogin() {
  if (!isFreeeAutoFillEnabled) {
    return;
  }

  if (!freeeConfig.username || !freeeConfig.password) {
    console.log('Freee credentials not configured');
    return;
  }

  const usernameField = document.querySelector('input[name=loginId]');
  const passwordField = document.querySelector('input[name=password]');

  if (usernameField && passwordField) {
    // ユーザー名を入力する
    if (inputValueSetter) {
      inputValueSetter.call(usernameField, freeeConfig.username);
    } else {
      usernameField.value = freeeConfig.username;
    }
    usernameField.dispatchEvent(new Event('input', { bubbles: true }));

    // パスワードを入力する
    if (inputValueSetter) {
      inputValueSetter.call(passwordField, freeeConfig.password);
    } else {
      passwordField.value = freeeConfig.password;
    }
    passwordField.dispatchEvent(new Event('input', { bubbles: true }));

    console.log('Freee login credentials filled');

    // ログインボタンを自動でクリックする
    setTimeout(() => {
      const loginButton = document.querySelector('button[type=submit]');
      if (loginButton && loginButton.textContent.includes('ログイン')) {
        loginButton.click();
        console.log('Login button clicked');
      }
    }, 500);
  } else {
    // フィールドが見つからないため、後で再試行する
    setTimeout(autoFillFreeeLogin, 300);
  }
}

// FreeeのOTPページの自動入力
async function autoFillFreeeOTP() {
  if (!isFreeeAutoFillEnabled) {
    console.log('Freee auto-fill is disabled');
    return;
  }

  if (!freeeConfig.otpSecret) {
    console.log('Freee OTP secret not configured');
    return;
  }

  const otpField = document.querySelector('input#__security_code');

  if (!otpField) {
    // OTPフィールドが見つからないため、後で再試行する
    setTimeout(autoFillFreeeOTP, 300);
    return;
  }

  try {
    // TOTPを生成する
    const { otp, secondsRemaining } = await window.generateTOTP(freeeConfig.otpSecret);

    console.log(`Generated OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 残り時間が3秒未満の場合、新しいOTPを待つ
    if (secondsRemaining < 3) {
      setTimeout(autoFillFreeeOTP, (secondsRemaining + 1) * 1000);
      return;
    }

    // OTPを入力する
    if (inputValueSetter) {
      inputValueSetter.call(otpField, otp);
    } else {
      otpField.value = otp;
    }
    otpField.dispatchEvent(new Event('input', { bubbles: true }));

    console.log('Freee OTP filled');

    // 認証ボタンを自動でクリックする
    setTimeout(() => {
      const authButton = document.querySelector('button.vb-button');
      if (authButton && authButton.textContent.includes('認証')) {
        authButton.click();
        console.log('Auth button clicked');
      }
    }, 500);
  } catch (error) {
    console.error('Error generating OTP:', error);
  }
}

// Freeeの自動入力を確認して実行する
function checkAndAutoFillFreee() {
  const pathname = window.location.pathname;

  // freeeのドメインかどうかを確認する
  if (!window.location.hostname.includes('freee.co.jp')) {
    return;
  }

  // ログインページ
  if (pathname.startsWith('/sessions/new')) {
    console.log('Freee login page detected');
    setTimeout(autoFillFreeeLogin, 500);
  }
  // OTPページ
  else if (pathname.startsWith('/login/one_time_password')) {
    console.log('Freee OTP page detected');
    setTimeout(autoFillFreeeOTP, 500);
  }
}

// ページ読み込み時にFreeeの自動入力チェックを実行する
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', checkAndAutoFillFreee);
} else {
  checkAndAutoFillFreee();
}

// ========== AWS自動入力機能 ==========

// AWSログインページの自動入力
async function autoFillAwsLogin() {
  if (!isAwsAutoFillEnabled) {
    console.log('AWS auto-fill is disabled');
    return;
  }

  if (!awsConfig.username || !awsConfig.password) {
    console.log('AWS credentials not configured');
    return;
  }

  // AWS IAMログインページの入力欄（新UI）
  const accountField = document.querySelector('input#account') ||
                       document.querySelector('input[name="account"]');
  const usernameField = document.querySelector('input#username') ||
                        document.querySelector('input[name="username"]') ||
                        document.querySelector('input[type="email"]') ||
                        document.querySelector('input#resolving_input');
  const passwordField = document.querySelector('input#password') ||
                        document.querySelector('input[name="password"]') ||
                        document.querySelector('input[type="password"]');

  // いずれかのフィールドが見つかったか確認する
  if (!accountField && !usernameField && !passwordField) {
    // フィールドが見つからないため、後で再試行する
    setTimeout(autoFillAwsLogin, 300);
    return;
  }

  // アカウントIDを入力する（存在する場合）
  if (accountField && awsConfig.accountId && !accountField.value) {
    if (inputValueSetter) {
      inputValueSetter.call(accountField, awsConfig.accountId);
    } else {
      accountField.value = awsConfig.accountId;
    }
    accountField.dispatchEvent(new Event('input', { bubbles: true }));
    accountField.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('AWS account ID filled');
  }

  // ユーザー名を入力する（存在する場合）
  if (usernameField && !usernameField.value) {
    if (inputValueSetter) {
      inputValueSetter.call(usernameField, awsConfig.username);
    } else {
      usernameField.value = awsConfig.username;
    }
    usernameField.dispatchEvent(new Event('input', { bubbles: true }));
    usernameField.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('AWS username filled');
  }

  // パスワードを入力する（存在する場合）
  if (passwordField && !passwordField.value) {
    if (inputValueSetter) {
      inputValueSetter.call(passwordField, awsConfig.password);
    } else {
      passwordField.value = awsConfig.password;
    }
    passwordField.dispatchEvent(new Event('input', { bubbles: true }));
    passwordField.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('AWS password filled');
  }

  // すべてのフィールドの入力完了を待ってから、送信ボタンを自動でクリックする
  setTimeout(() => {
    // Sign inボタンを探す
    const signInButton = document.querySelector('button#signin_button') ||
                        document.querySelector('button[type="submit"]') ||
                        document.querySelector('input[type="submit"]') ||
                        Array.from(document.querySelectorAll('button')).find(btn =>
                          btn.textContent.includes('Sign in') ||
                          btn.textContent.includes('ログイン') ||
                          btn.textContent.includes('Next')
                        );

    if (signInButton) {
      signInButton.click();
      console.log('AWS sign in button clicked');
    }
  }, 800);
}

// AWS MFAページの自動入力
async function autoFillAwsMFA() {
  if (!isAwsAutoFillEnabled) {
    console.log('AWS auto-fill is disabled');
    return;
  }

  if (!awsConfig.otpSecret) {
    console.log('AWS OTP secret not configured');
    return;
  }

  // 複数のセレクタでMFA入力欄を探す（注意: AWSはキャメルケースのmfaCodeを使用）
  const mfaField = document.querySelector('input#mfaCode') ||
                   document.querySelector('input[name="mfaCode"]') ||
                   document.querySelector('input[data-testid="signin-input-mfa"]') ||
                   document.querySelector('input[name="mfacode"]') ||
                   document.querySelector('input[name="mfa_code"]') ||
                   document.querySelector('input#mfa_code') ||
                   document.querySelector('input#mfacode') ||
                   document.querySelector('input[autocomplete="one-time-code"]') ||
                   document.querySelector('input[inputmode="numeric"]') ||
                   document.querySelector('input[type="text"][placeholder*="code"]') ||
                   Array.from(document.querySelectorAll('input[type="text"]')).find(input => {
                     const label = input.closest('div')?.textContent || '';
                     return label.includes('MFA') || label.includes('authentication') || label.includes('認証');
                   });

  if (!mfaField) {
    console.log('AWS MFA field not found, retrying...');
    // MFAフィールドが見つからないため、後で再試行する（最大10回まで）
    if (!autoFillAwsMFA.retryCount) autoFillAwsMFA.retryCount = 0;
    if (autoFillAwsMFA.retryCount < 10) {
      autoFillAwsMFA.retryCount++;
      setTimeout(autoFillAwsMFA, 500);
    } else {
      console.log('AWS MFA field not found after 10 retries');
      autoFillAwsMFA.retryCount = 0;
    }
    return;
  }

  // 再試行回数をリセットする
  autoFillAwsMFA.retryCount = 0;
  console.log('AWS MFA field found:', mfaField);

  try {
    // TOTPを生成する
    console.log('AWS OTP secret length:', awsConfig.otpSecret.length);
    console.log('AWS OTP secret (first 10 chars):', awsConfig.otpSecret.substring(0, 10) + '...');

    const { otp, secondsRemaining } = await window.generateTOTP(awsConfig.otpSecret);

    console.log(`Generated AWS OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 残り時間が3秒未満の場合、新しいOTPを待つ
    if (secondsRemaining < 3) {
      setTimeout(autoFillAwsMFA, (secondsRemaining + 1) * 1000);
      return;
    }

    // OTPを入力する
    if (inputValueSetter) {
      inputValueSetter.call(mfaField, otp);
    } else {
      mfaField.value = otp;
    }
    mfaField.dispatchEvent(new Event('input', { bubbles: true }));
    mfaField.dispatchEvent(new Event('change', { bubbles: true }));

    console.log('AWS MFA code filled');

    // 送信ボタンを自動でクリックする（誤クリックを避けるためdata-testidを優先使用）
    setTimeout(() => {
      const submitButton = document.querySelector('button[data-testid="mfa-submit-button"]') ||
                          document.querySelector('button[type="submit"]') ||
                          document.querySelector('input[type="submit"]') ||
                          Array.from(document.querySelectorAll('button')).find(btn =>
                            btn.textContent.includes('Sign in') &&
                            !btn.textContent.includes('different account') &&
                            btn.getAttribute('type') === 'submit'
                          );

      if (submitButton) {
        console.log('Found submit button:', submitButton.textContent.trim());
        submitButton.click();
        console.log('MFA submit button clicked');
      } else {
        console.log('Submit button not found');
      }
    }, 500);
  } catch (error) {
    console.error('Error generating AWS OTP:', error);
  }
}

// AWSの自動入力を確認して実行する
function checkAndAutoFillAws() {
  const hostname = window.location.hostname;
  const pathname = window.location.pathname;


  // AWSログインページかどうかを確認する
  if (!hostname.includes('signin.aws.amazon.com') && !hostname.includes('console.aws.amazon.com')) {
    return;
  }

  // まずMFA入力欄があるか確認する（最優先）
  const mfaField = document.querySelector('input#mfaCode') ||
                   document.querySelector('input[name="mfaCode"]') ||
                   document.querySelector('input[data-testid="signin-input-mfa"]') ||
                   document.querySelector('input[name="mfacode"]') ||
                   document.querySelector('input[name="mfa_code"]') ||
                   document.querySelector('input#mfa_code') ||
                   document.querySelector('input#mfacode') ||
                   document.querySelector('input[inputmode="numeric"]');

  if (mfaField) {
    console.log('AWS MFA page detected immediately');
    setTimeout(autoFillAwsMFA, 500);
    return;
  }

  // ログインページかどうかを判定する
  if (pathname.includes('/oauth') || pathname.includes('/signin') || pathname.includes('/authenticate')) {
    console.log('AWS login page detected');
    setTimeout(autoFillAwsLogin, 500);
  } else {
    // ログインフローの他のページの可能性があるため、チェックを継続する
    console.log('AWS page detected, will continue checking for MFA field...');
  }
}

// ページのDOM変化を監視し、MFAページの出現を検出する
function observeAwsPageChanges() {
  const hostname = window.location.hostname;

  // AWSページ上でのみ監視する
  if (!hostname.includes('signin.aws.amazon.com') && !hostname.includes('console.aws.amazon.com')) {
    return;
  }

  console.log('Starting AWS page observer on:', window.location.href);

  let mfaDetected = false;

  // MutationObserverを作成してDOM変化を監視する
  const observer = new MutationObserver((mutations) => {
    // 重複検出を避ける
    if (mfaDetected) return;

    // MFA入力欄が出現したか確認する（autoFillAwsMFAと同じセレクタを使用）
    const mfaField = document.querySelector('input#mfaCode') ||
                     document.querySelector('input[name="mfaCode"]') ||
                     document.querySelector('input[data-testid="signin-input-mfa"]') ||
                     document.querySelector('input[name="mfacode"]') ||
                     document.querySelector('input[name="mfa_code"]') ||
                     document.querySelector('input#mfa_code') ||
                     document.querySelector('input#mfacode') ||
                     document.querySelector('input[autocomplete="one-time-code"]') ||
                     document.querySelector('input[inputmode="numeric"]');

    if (mfaField && isAwsAutoFillEnabled) {
      console.log('AWS MFA field detected via observer:', mfaField);
      mfaDetected = true;
      // 重複発火を避けるためオブザーバーを切断する
      observer.disconnect();
      setTimeout(autoFillAwsMFA, 500);
    }
  });

  // body全体の変化の監視を開始する
  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    console.log('AWS page observer started successfully');
  } else {
    console.log('Document body not ready, waiting...');
    setTimeout(observeAwsPageChanges, 100);
  }
}

// SPAのページ遷移を監視する（AWSのシングルページアプリ向け）
let lastAwsUrl = window.location.href;
function checkAwsUrlChange() {
  const hostname = window.location.hostname;
  if (hostname.includes('signin.aws.amazon.com') || hostname.includes('console.aws.amazon.com')) {
    if (window.location.href !== lastAwsUrl) {
      console.log('AWS URL changed from', lastAwsUrl, 'to', window.location.href);
      lastAwsUrl = window.location.href;
      // URLが変化したため、再チェックする
      setTimeout(() => {
        checkAndAutoFillAws();
        observeAwsPageChanges();
      }, 500);
    }
  }
}

// URL変化を定期的にチェックする（SPA遷移向け）
setInterval(checkAwsUrlChange, 1000);

// ページ読み込み時にAWSの自動入力チェックを実行する
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    checkAndAutoFillAws();
    observeAwsPageChanges();
  });
} else {
  console.log('Document already loaded - initializing AWS auto-fill');
  checkAndAutoFillAws();
  observeAwsPageChanges();
}

// ========== kintone自動入力機能 ==========

// ドメインに応じてkintoneの設定を取得する
function getKintoneConfig() {
  const hostname = window.location.hostname;
  if (hostname.includes('dev-ourvalue.cybozu.com')) {
    console.log('Using kintone DEV config');
    return kintoneDevConfig;
  }
  console.log('Using kintone PROD config');
  return kintoneConfig;
}

// kintoneログインページの自動入力
async function autoFillKintoneLogin() {
  if (!isKintoneAutoFillEnabled) {
    console.log('kintone auto-fill is disabled');
    return;
  }

  const config = getKintoneConfig();

  if (!config.username || !config.password) {
    console.log('kintone credentials not configured');
    return;
  }

  // kintoneログインページの入力欄
  const usernameField = document.querySelector('input[name="username"]') ||
                        document.querySelector('input#username-\\:0-text');
  const passwordField = document.querySelector('input[name="password"]') ||
                        document.querySelector('input#password-\\:1-text');

  // フィールドが見つかったか確認する
  if (!usernameField && !passwordField) {
    // フィールドが見つからないため、後で再試行する
    setTimeout(autoFillKintoneLogin, 300);
    return;
  }

  // ユーザー名を入力する
  if (usernameField && !usernameField.value) {
    if (inputValueSetter) {
      inputValueSetter.call(usernameField, config.username);
    } else {
      usernameField.value = config.username;
    }
    usernameField.dispatchEvent(new Event('input', { bubbles: true }));
    usernameField.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('kintone username filled');
  }

  // パスワードを入力する
  if (passwordField && !passwordField.value) {
    if (inputValueSetter) {
      inputValueSetter.call(passwordField, config.password);
    } else {
      passwordField.value = config.password;
    }
    passwordField.dispatchEvent(new Event('input', { bubbles: true }));
    passwordField.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('kintone password filled');
  }

  // すべてのフィールドの入力完了を待ってから、送信ボタンを自動でクリックする
  setTimeout(() => {
    // ログインボタンを探す
    const loginButton = document.querySelector('input.login-button[type="submit"]') ||
                        document.querySelector('button.login-button[type="submit"]') ||
                        Array.from(document.querySelectorAll('input[type="submit"], button[type="submit"]')).find(btn =>
                          btn.classList.contains('login-button') ||
                          (btn.value && btn.value.includes('ログイン'))
                        );

    if (loginButton) {
      loginButton.click();
      console.log('kintone login button clicked');
    }
  }, 500);
}

// kintone二段階認証ページの自動入力
async function autoFillKintoneOTP() {
  if (!isKintoneAutoFillEnabled) {
    console.log('kintone auto-fill is disabled');
    return;
  }

  const config = getKintoneConfig();

  if (!config.otpSecret) {
    console.log('kintone OTP secret not configured');
    return;
  }

  // 複数のセレクタでOTP入力欄を探す
  const otpField = document.querySelector('input[name="tfaPassword"]') ||
                   document.querySelector('input#tfaPassword-\\:2-text') ||
                   document.querySelector('input[maxlength="6"][autocomplete="off"]');

  if (!otpField) {
    console.log('kintone OTP field not found, retrying...');
    // OTPフィールドが見つからないため、後で再試行する（最大10回まで）
    if (!autoFillKintoneOTP.retryCount) autoFillKintoneOTP.retryCount = 0;
    if (autoFillKintoneOTP.retryCount < 10) {
      autoFillKintoneOTP.retryCount++;
      setTimeout(autoFillKintoneOTP, 500);
    } else {
      console.log('kintone OTP field not found after 10 retries');
      autoFillKintoneOTP.retryCount = 0;
    }
    return;
  }

  // 再試行回数をリセットする
  autoFillKintoneOTP.retryCount = 0;
  console.log('kintone OTP field found:', otpField);

  try {
    // TOTPを生成する
    console.log('kintone OTP secret length:', config.otpSecret.length);
    console.log('kintone OTP secret (first 10 chars):', config.otpSecret.substring(0, 10) + '...');

    const { otp, secondsRemaining } = await window.generateTOTP(config.otpSecret);

    console.log(`Generated kintone OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 残り時間が3秒未満の場合、新しいOTPを待つ
    if (secondsRemaining < 3) {
      setTimeout(autoFillKintoneOTP, (secondsRemaining + 1) * 1000);
      return;
    }

    // OTPを入力する
    if (inputValueSetter) {
      inputValueSetter.call(otpField, otp);
    } else {
      otpField.value = otp;
    }
    otpField.dispatchEvent(new Event('input', { bubbles: true }));
    otpField.dispatchEvent(new Event('change', { bubbles: true }));

    console.log('kintone OTP code filled');

    // 送信ボタンを自動でクリックする
    setTimeout(() => {
      const submitButton = document.querySelector('input.login-button[type="button"]') ||
                          document.querySelector('button.login-button[type="button"]') ||
                          Array.from(document.querySelectorAll('input[type="button"], button[type="button"]')).find(btn =>
                            btn.classList.contains('login-button') ||
                            (btn.value && btn.value.includes('ログイン'))
                          );

      if (submitButton) {
        console.log('Found submit button:', submitButton);
        submitButton.click();
        console.log('kintone OTP submit button clicked');
      } else {
        console.log('Submit button not found');
      }
    }, 500);
  } catch (error) {
    console.error('Error generating kintone OTP:', error);
  }
}

// kintoneの自動入力を確認して実行する
function checkAndAutoFillKintone() {
  const hostname = window.location.hostname;

  // kintoneログインページかどうかを確認する
  if (!hostname.includes('cybozu.com')) {
    return;
  }

  // まずOTP入力欄があるか確認する（最優先）
  const otpField = document.querySelector('input[name="tfaPassword"]') ||
                   document.querySelector('input#tfaPassword-\\:2-text');

  if (otpField) {
    console.log('kintone OTP page detected immediately');
    setTimeout(autoFillKintoneOTP, 500);
    return;
  }

  // ログインページかどうかを判定する
  const usernameField = document.querySelector('input[name="username"]');
  const passwordField = document.querySelector('input[name="password"]');

  if (usernameField || passwordField) {
    console.log('kintone login page detected');
    setTimeout(autoFillKintoneLogin, 500);
  } else {
    // ログインフローの他のページの可能性があるため、チェックを継続する
    console.log('kintone page detected, will continue checking for OTP field...');
  }
}

// ページのDOM変化を監視し、OTPページの出現を検出する
function observeKintonePageChanges() {
  const hostname = window.location.hostname;

  // kintoneページ上でのみ監視する
  if (!hostname.includes('cybozu.com')) {
    return;
  }

  console.log('Starting kintone page observer on:', window.location.href);

  let otpDetected = false;

  // MutationObserverを作成してDOM変化を監視する
  const observer = new MutationObserver((mutations) => {
    // 重複検出を避ける
    if (otpDetected) return;

    // OTP入力欄が出現したか確認する
    const otpField = document.querySelector('input[name="tfaPassword"]') ||
                     document.querySelector('input#tfaPassword-\\:2-text') ||
                     document.querySelector('input[maxlength="6"][autocomplete="off"]');

    if (otpField && isKintoneAutoFillEnabled) {
      console.log('kintone OTP field detected via observer:', otpField);
      otpDetected = true;
      // 重複発火を避けるためオブザーバーを切断する
      observer.disconnect();
      setTimeout(autoFillKintoneOTP, 500);
    }
  });

  // body全体の変化の監視を開始する
  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    console.log('kintone page observer started successfully');
  } else {
    console.log('Document body not ready, waiting...');
    setTimeout(observeKintonePageChanges, 100);
  }
}

// ページ読み込み時にkintoneの自動入力チェックを実行する
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    checkAndAutoFillKintone();
    observeKintonePageChanges();
  });
} else {
  checkAndAutoFillKintone();
  observeKintonePageChanges();
  checkAndAutoFillKintone();
  observeKintonePageChanges();
}