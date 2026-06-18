let isAutoFillEnabled = true;
let isPtkEnabled = true; // PTK自动插入开关
let isFreeeAutoFillEnabled = true; // Freee自动填充开关
let isAwsAutoFillEnabled = true; // AWS自动填充开关
let isKintoneAutoFillEnabled = true; // kintone自动填充开关
let lastFilledCode = null;
let lastFilledTime = 0;
let makeshopFieldTimer = null;
let cachedCode = null;
let codeCheckCount = 0;
let pageLoadTime = Date.now(); // 记录页面加载时间

// 新统一自动登录系统的网站配置
let autoLoginSites = [];
let activeSite = null; // 当前页面匹配的网站配置

// Domain to PTK value mapping - 从storage加载
let DOMAIN_PTK_MAP = {};

// Freee配置 - 通过扩展弹窗(popup)填入，保存在 chrome.storage
// ⚠️ 请勿在此硬编码真实密码/OTP密钥；留空即可，运行时从 storage 读取
let freeeConfig = {
  username: '',  // 在扩展弹窗中填入你的Freee用户名
  password: '',  // 在扩展弹窗中填入你的Freee密码
  otpSecret: ''  // 在扩展弹窗中填入你的Freee OTP密钥 (Base32)
};

// AWS配置 - 通过扩展弹窗(popup)填入，保存在 chrome.storage
let awsConfig = {
  accountId: '',  // 在扩展弹窗中填入你的AWS账号ID
  username: '',   // 在扩展弹窗中填入你的AWS用户名/邮箱
  password: '',   // 在扩展弹窗中填入你的AWS密码
  otpSecret: ''   // 在扩展弹窗中填入你的AWS MFA密钥 (Base32)
};

// kintone生产环境配置 (ourvalue.cybozu.com) - 通过扩展弹窗(popup)填入
let kintoneConfig = {
  username: '',
  password: '',
  otpSecret: ''
};

// kintone开发环境配置 (dev-ourvalue.cybozu.com) - 通过扩展弹窗(popup)填入
let kintoneDevConfig = {
  username: '',
  password: '',
  otpSecret: ''
};

// 安全地获取存储设置
try {
  chrome.storage.local.get([
    'autoFillEnabled',
    'ptkEnabled',
    'ptkConfigs',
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
      isPtkEnabled = result.ptkEnabled !== false;
      isFreeeAutoFillEnabled = result.freeeAutoFillEnabled !== false;
      isAwsAutoFillEnabled = result.awsAutoFillEnabled !== false;
      isKintoneAutoFillEnabled = result.kintoneAutoFillEnabled !== false;

      // 加载PTK配置
      if (result.ptkConfigs && Array.isArray(result.ptkConfigs)) {
        DOMAIN_PTK_MAP = {};
        result.ptkConfigs.forEach(config => {
          if (config.domain && config.ptkValue && config.enabled) {
            DOMAIN_PTK_MAP[config.domain] = config.ptkValue;
          }
        });
      }

      // PTK map is now loaded — run PTK check immediately
      checkAndInsertPTK();

      // 加载Freee配置 - 如果storage有值则覆盖代码中的默认值
      if (result.freeeUsername) freeeConfig.username = result.freeeUsername;
      if (result.freeePassword) freeeConfig.password = result.freeePassword;
      if (result.freeeOtpSecret) freeeConfig.otpSecret = result.freeeOtpSecret;

      // 加载AWS配置 - 如果storage有值则覆盖代码中的默认值
      if (result.awsUsername) awsConfig.username = result.awsUsername;
      if (result.awsPassword) awsConfig.password = result.awsPassword;
      if (result.awsOtpSecret) awsConfig.otpSecret = result.awsOtpSecret;

      // 加载自动登录网站配置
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
    if (changes.ptkEnabled) {
      isPtkEnabled = changes.ptkEnabled.newValue;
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
    if (changes.ptkConfigs) {
      // 更新PTK配置映射
      const ptkConfigs = changes.ptkConfigs.newValue;
      if (ptkConfigs && Array.isArray(ptkConfigs)) {
        DOMAIN_PTK_MAP = {};
        ptkConfigs.forEach(config => {
          if (config.domain && config.ptkValue && config.enabled) {
            DOMAIN_PTK_MAP[config.domain] = config.ptkValue;
          }
        });
      }
    }
    if (changes.autoLoginSites) {
      autoLoginSites = Array.isArray(changes.autoLoginSites.newValue) ? changes.autoLoginSites.newValue : [];
      initAutoLoginSystem();
    }
    // 更新Freee配置 - 只有当新值存在时才更新
    if (changes.freeeUsername && changes.freeeUsername.newValue) {
      freeeConfig.username = changes.freeeUsername.newValue;
    }
    if (changes.freeePassword && changes.freeePassword.newValue) {
      freeeConfig.password = changes.freeePassword.newValue;
    }
    if (changes.freeeOtpSecret && changes.freeeOtpSecret.newValue) {
      freeeConfig.otpSecret = changes.freeeOtpSecret.newValue;
    }
    // 更新AWS配置 - 只有当新值存在时才更新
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

// 监听来自background script的验证码通知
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
  
  // 专门检测 Makeshop 的验证码输入框
  if (element.id === 'recoveryOrAuthCode') {
    return true;
  }
  
  // 检查placeholder是否包含"6文字"或其他验证码相关的关键词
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
    '验证码', '验证', '校验码', '动态码', '短信码', '認証', 'recovery',
    'sms', 'auth', 'factor', '2fa', 'mfa', 'totp'
  ];
  
  const hasKeyword = keywords.some(keyword => attributes.includes(keyword));
  
  const isNumberType = element.type === 'number' || element.type === 'tel' || element.type === 'text';
  const hasMaxLength = element.maxLength === 6 || element.getAttribute('max-length') === '6';
  const hasPattern = /^\d/.test(element.pattern || '');
  
  return hasKeyword || (isNumberType && hasMaxLength) || hasPattern;
}

function findVerificationCodeFields() {
  // 优先查找特定的 Makeshop 验证码输入框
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
    // 尝试访问chrome.runtime来检查上下文是否有效
    return chrome.runtime && chrome.runtime.id;
  } catch (error) {
    return false;
  }
}

// Vue/React兼容的输入值设置方法
function setInputValue(element, value) {
  // 方法1: 使用原生setter绕过框架拦截
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  )?.set;
  if (nativeSetter) {
    nativeSetter.call(element, value);
  } else {
    element.value = value;
  }

  // Vue 3 / Vuetify需要InputEvent而非普通Event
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
  
  // 检查扩展上下文是否有效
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
    
    // 总是获取最新的验证码，不使用缓存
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

        // 添加Enter键监听器
        addEnterKeySupport(fields[0]);
      } else if (fields.length > 1 && fields.length <= code.length) {
        for (let i = 0; i < fields.length && i < code.length; i++) {
          setInputValue(fields[i], code[i]);
          highlightField(fields[i], true);
        }
        
        // 给最后一个字段添加Enter键支持
        if (fields.length > 0) {
          addEnterKeySupport(fields[fields.length - 1]);
        }
      }
      
      lastFilledCode = code;
      lastFilledTime = now;
      
      showNotification(`已填入Makeshop验证码: ${code}`, 'success');

      // 自动提交表单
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
  
  // 直接填充验证码（使用Vue兼容的方式）
  setInputValue(field, code);
  highlightField(field, true);
  
  // 添加Enter键支持
  addEnterKeySupport(field);
  
  // 更新状态
  lastFilledCode = code;
  lastFilledTime = now;
  
  showNotification(`已填入Makeshop验证码: ${code}`, 'success');

  // 自动提交表单
  setTimeout(() => {
    // Auto-submitting form after code fill
    submitForm(field);
  }, 0);
}

function addEnterKeySupport(field) {
  // 避免重复添加监听器
  if (field.hasAttribute('data-enter-listener')) {
    return;
  }
  
  field.setAttribute('data-enter-listener', 'true');
  
  field.addEventListener('keypress', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      // Enter key pressed in verification field
      
      // 尝试提交表单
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
        showNotification('请手动点击送信按钮', 'info');
      }
    }, 300);
  } else {
    showNotification('请手动点击送信按钮', 'info');
  }
}

function findSubmitButton(field) {
  // Looking for submit button
  
  // 专门针对你提供的Makeshop按钮结构
  const makeshopSelectors = [
    'button.v-btn.p-button.p-button-karte', // 完整的类名组合
    'button[data-v-f84de33f].v-btn.p-button', // 带data属性的按钮
    '.p-button-karte-inner', // 内部元素，然后找父按钮
    'button.v-btn:has(.p-button-karte)', // 包含内部类的按钮
  ];
  
  // Trying Makeshop-specific selectors
  
  // 方法1: 直接查找特定的Makeshop按钮
  for (const selector of makeshopSelectors) {
    try {
      let buttons;
      if (selector === '.p-button-karte-inner') {
        // 特殊处理：先找内部元素，再找按钮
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
  
  // 方法2: 查找所有按钮并检查文本内容
  // Fallback: checking all buttons
  const allButtons = document.querySelectorAll('button, input[type="button"], input[type="submit"]');
  
  for (const button of allButtons) {
    const fullText = button.textContent || button.innerText || button.value || '';
    const cleanText = fullText.replace(/\s+/g, ' ').trim();
    
    if (cleanText.includes('送信') && button.offsetParent !== null && !button.disabled) {
      return button;
    }
  }
  
  // 方法3: 最后的尝试 - 查找任何可见的按钮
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
      // 检查是否有新增的节点
      if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // 检查新增的节点是否是输入框或包含输入框
            if (node.tagName === 'INPUT' || node.querySelector && node.querySelector('input')) {
              shouldCheck = true;
              break;
            }
          }
        }
      }
      // 检查属性变化（如style变化使元素可见）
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
        // 检查一般的验证码字段
        const codeFields = findVerificationCodeFields();
        if (codeFields.length > 0) {
          autoFillCode(codeFields);
        }
        
        // 也检查特定的Makeshop字段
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

// 检查是否在Makeshop相关页面
function isMakeshopPage() {
  // 如果新系统已经接管了当前URL，旧的Makeshop处理器跳过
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

// 确保在页面完全加载后启动
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', checkAndInitialize);
} else {
  // 如果页面已经加载完成，立即执行
  checkAndInitialize();
}

function checkAndInitialize() {
  // 等待一下让页面完全渲染
  setTimeout(() => {
    if (isMakeshopPage()) {
      // Makeshop page detected, initializing extension
      initializeExtension();
    } else {
      // Not a Makeshop auth page, extension will not activate
    }
  }, 500);
}

// PTK自动插入功能
function checkAndInsertPTK() {
  if (!isPtkEnabled) {
    return;
  }

  const currentHostname = window.location.hostname;

  // 检查当前域名是否在支持列表中
  if (DOMAIN_PTK_MAP.hasOwnProperty(currentHostname)) {
    const url = new URL(window.location.href);

    // 检查ptk参数是否已存在
    if (!url.searchParams.has('ptk')) {
      // 添加对应域名的ptk参数值
      url.searchParams.set('ptk', DOMAIN_PTK_MAP[currentHostname]);

      console.log('PTK parameter added, redirecting to:', url.toString());

      // 重定向到带有ptk参数的新URL
      window.location.replace(url.toString());
    } else {
      console.log('PTK parameter already exists');
    }
  }
}

function initializeExtension() {
  // Initializing Makeshop auto-fill extension
  console.log('Makeshop auto-fill initialization started');

  // 立即检查一次
  setTimeout(() => {
    // Initial verification field check
    const codeFields = findVerificationCodeFields();
    if (codeFields.length > 0) {
      autoFillCode(codeFields);
    }
  }, 500);

  // 专门针对 Makeshop 的字段检查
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

      // 总是获取最新验证码，不使用缓存
      autoFillCode([makeshopField], false);

      // 如果成功填充了验证码，可以减少检查频率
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
  
  // 立即检查一次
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
      showNotification('未找到验证码输入框', 'info');
    }
  }
});

// ========== 统一自动登录系统 ==========

// 通用选择器（按优先级）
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

const SUBMIT_BUTTON_TEXTS = ['ログイン', '送信', '認証', 'サインイン', 'Sign in', 'Sign In', 'Submit', 'Login', 'Log in', 'Next', '次へ', '確認', '登录', '提交'];

// 查找匹配当前URL的网站配置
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

// 查找第一个匹配的元素
function querySelectorList(selectors) {
  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    } catch (e) { /* ignore invalid selector */ }
  }
  return null;
}

// 查找提交按钮（按文本匹配）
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

// 统一填充函数（Vue/React兼容）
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

// 处理网站的自动登录
const siteState = {
  filledUsername: false,
  filledPassword: false,
  filledCode: false,
  clickedSubmit: false,
  lastCodeSubmit: 0
};

async function processSiteAutoFill() {
  if (!activeSite) return;

  // 1) 用户名 + 密码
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

  // 2) 如果用户名/密码刚填完，点击提交（除非有2FA直接出现）
  const codeField = querySelectorList(GENERIC_CODE_SELECTORS);

  // 没有验证码字段，但刚填了密码 → 提交登录
  if (!codeField && (siteState.filledUsername || siteState.filledPassword) && !siteState.clickedSubmit) {
    const submitBtn = findSubmitButtonByText();
    if (submitBtn) {
      console.log(`[${activeSite.name}] Clicking login submit button`);
      siteState.clickedSubmit = true;
      setTimeout(() => submitBtn.click(), 500);
    }
    return;
  }

  // 3) 处理2FA验证码
  if (codeField && !codeField.value && activeSite.twoFactorType && activeSite.twoFactorType !== 'none') {
    if (siteState.filledCode) return; // 已填过本次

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
          // 只用页面加载附近的邮件验证码（30秒缓冲）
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

      // 点击提交（验证码提交）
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
  // 重置状态
  Object.assign(siteState, {
    filledUsername: false,
    filledPassword: false,
    filledCode: false,
    clickedSubmit: false,
    lastCodeSubmit: 0
  });

  // 立即检查 + 定时检查 + MutationObserver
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

// ========== Freee自动填充功能 ==========

// 获取input元素的原生setter
const inputValueSetter = Object.getOwnPropertyDescriptor(
  window.HTMLInputElement.prototype,
  'value'
)?.set;

// Freee登录页面自动填充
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
    // 填充用户名
    if (inputValueSetter) {
      inputValueSetter.call(usernameField, freeeConfig.username);
    } else {
      usernameField.value = freeeConfig.username;
    }
    usernameField.dispatchEvent(new Event('input', { bubbles: true }));

    // 填充密码
    if (inputValueSetter) {
      inputValueSetter.call(passwordField, freeeConfig.password);
    } else {
      passwordField.value = freeeConfig.password;
    }
    passwordField.dispatchEvent(new Event('input', { bubbles: true }));

    console.log('Freee login credentials filled');

    // 自动点击登录按钮
    setTimeout(() => {
      const loginButton = document.querySelector('button[type=submit]');
      if (loginButton && loginButton.textContent.includes('ログイン')) {
        loginButton.click();
        console.log('Login button clicked');
      }
    }, 500);
  } else {
    // 字段未找到，稍后重试
    setTimeout(autoFillFreeeLogin, 300);
  }
}

// Freee OTP页面自动填充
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
    // OTP字段未找到，稍后重试
    setTimeout(autoFillFreeeOTP, 300);
    return;
  }

  try {
    // 生成TOTP
    const { otp, secondsRemaining } = await window.generateTOTP(freeeConfig.otpSecret);

    console.log(`Generated OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 如果剩余时间少于3秒，等待新的OTP
    if (secondsRemaining < 3) {
      setTimeout(autoFillFreeeOTP, (secondsRemaining + 1) * 1000);
      return;
    }

    // 填充OTP
    if (inputValueSetter) {
      inputValueSetter.call(otpField, otp);
    } else {
      otpField.value = otp;
    }
    otpField.dispatchEvent(new Event('input', { bubbles: true }));

    console.log('Freee OTP filled');

    // 自动点击认证按钮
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

// 检查并执行Freee自动填充
function checkAndAutoFillFreee() {
  const pathname = window.location.pathname;

  // 检查是否是freee域名
  if (!window.location.hostname.includes('freee.co.jp')) {
    return;
  }

  // 登录页面
  if (pathname.startsWith('/sessions/new')) {
    console.log('Freee login page detected');
    setTimeout(autoFillFreeeLogin, 500);
  }
  // OTP页面
  else if (pathname.startsWith('/login/one_time_password')) {
    console.log('Freee OTP page detected');
    setTimeout(autoFillFreeeOTP, 500);
  }
}

// 在页面加载时执行freee自动填充检查
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', checkAndAutoFillFreee);
} else {
  checkAndAutoFillFreee();
}

// ========== AWS自动填充功能 ==========

// AWS登录页面自动填充
async function autoFillAwsLogin() {
  if (!isAwsAutoFillEnabled) {
    console.log('AWS auto-fill is disabled');
    return;
  }

  if (!awsConfig.username || !awsConfig.password) {
    console.log('AWS credentials not configured');
    return;
  }

  // AWS IAM登录页面的输入框（新版界面）
  const accountField = document.querySelector('input#account') ||
                       document.querySelector('input[name="account"]');
  const usernameField = document.querySelector('input#username') ||
                        document.querySelector('input[name="username"]') ||
                        document.querySelector('input[type="email"]') ||
                        document.querySelector('input#resolving_input');
  const passwordField = document.querySelector('input#password') ||
                        document.querySelector('input[name="password"]') ||
                        document.querySelector('input[type="password"]');

  // 检查是否找到任何字段
  if (!accountField && !usernameField && !passwordField) {
    // 字段未找到，稍后重试
    setTimeout(autoFillAwsLogin, 300);
    return;
  }

  // 填充账户ID（如果存在）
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

  // 填充用户名（如果存在）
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

  // 填充密码（如果存在）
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

  // 等待所有字段填充完成后，自动点击提交按钮
  setTimeout(() => {
    // 查找Sign in按钮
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

// AWS MFA页面自动填充
async function autoFillAwsMFA() {
  if (!isAwsAutoFillEnabled) {
    console.log('AWS auto-fill is disabled');
    return;
  }

  if (!awsConfig.otpSecret) {
    console.log('AWS OTP secret not configured');
    return;
  }

  // 尝试多种选择器查找MFA输入框（注意：AWS使用驼峰式命名mfaCode）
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
    // MFA字段未找到，稍后重试（最多重试10次）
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

  // 重置重试计数
  autoFillAwsMFA.retryCount = 0;
  console.log('AWS MFA field found:', mfaField);

  try {
    // 生成TOTP
    console.log('AWS OTP secret length:', awsConfig.otpSecret.length);
    console.log('AWS OTP secret (first 10 chars):', awsConfig.otpSecret.substring(0, 10) + '...');

    const { otp, secondsRemaining } = await window.generateTOTP(awsConfig.otpSecret);

    console.log(`Generated AWS OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 如果剩余时间少于3秒，等待新的OTP
    if (secondsRemaining < 3) {
      setTimeout(autoFillAwsMFA, (secondsRemaining + 1) * 1000);
      return;
    }

    // 填充OTP
    if (inputValueSetter) {
      inputValueSetter.call(mfaField, otp);
    } else {
      mfaField.value = otp;
    }
    mfaField.dispatchEvent(new Event('input', { bubbles: true }));
    mfaField.dispatchEvent(new Event('change', { bubbles: true }));

    console.log('AWS MFA code filled');

    // 自动点击提交按钮（优先使用data-testid，避免点错按钮）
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

// 检查并执行AWS自动填充
function checkAndAutoFillAws() {
  const hostname = window.location.hostname;
  const pathname = window.location.pathname;


  // 检查是否是AWS登录页面
  if (!hostname.includes('signin.aws.amazon.com') && !hostname.includes('console.aws.amazon.com')) {
    return;
  }

  // 首先检查是否有MFA输入框（最高优先级）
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

  // 检测是否是登录页面
  if (pathname.includes('/oauth') || pathname.includes('/signin') || pathname.includes('/authenticate')) {
    console.log('AWS login page detected');
    setTimeout(autoFillAwsLogin, 500);
  } else {
    // 可能是登录流程的其他页面，继续检查
    console.log('AWS page detected, will continue checking for MFA field...');
  }
}

// 监听页面DOM变化，检测MFA页面出现
function observeAwsPageChanges() {
  const hostname = window.location.hostname;

  // 只在AWS页面上监听
  if (!hostname.includes('signin.aws.amazon.com') && !hostname.includes('console.aws.amazon.com')) {
    return;
  }

  console.log('Starting AWS page observer on:', window.location.href);

  let mfaDetected = false;

  // 创建MutationObserver监听DOM变化
  const observer = new MutationObserver((mutations) => {
    // 避免重复检测
    if (mfaDetected) return;

    // 检查是否出现了MFA输入框（使用与autoFillAwsMFA相同的选择器）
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
      // 断开观察器，避免重复触发
      observer.disconnect();
      setTimeout(autoFillAwsMFA, 500);
    }
  });

  // 开始观察整个body的变化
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

// 监听SPA页面导航（用于AWS单页应用）
let lastAwsUrl = window.location.href;
function checkAwsUrlChange() {
  const hostname = window.location.hostname;
  if (hostname.includes('signin.aws.amazon.com') || hostname.includes('console.aws.amazon.com')) {
    if (window.location.href !== lastAwsUrl) {
      console.log('AWS URL changed from', lastAwsUrl, 'to', window.location.href);
      lastAwsUrl = window.location.href;
      // URL变化，重新检查
      setTimeout(() => {
        checkAndAutoFillAws();
        observeAwsPageChanges();
      }, 500);
    }
  }
}

// 定期检查URL变化（用于SPA导航）
setInterval(checkAwsUrlChange, 1000);

// 在页面加载时执行AWS自动填充检查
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

// ========== kintone自动填充功能 ==========

// 根据域名获取kintone配置
function getKintoneConfig() {
  const hostname = window.location.hostname;
  if (hostname.includes('dev-ourvalue.cybozu.com')) {
    console.log('Using kintone DEV config');
    return kintoneDevConfig;
  }
  console.log('Using kintone PROD config');
  return kintoneConfig;
}

// kintone登录页面自动填充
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

  // kintone登录页面的输入框
  const usernameField = document.querySelector('input[name="username"]') ||
                        document.querySelector('input#username-\\:0-text');
  const passwordField = document.querySelector('input[name="password"]') ||
                        document.querySelector('input#password-\\:1-text');

  // 检查是否找到字段
  if (!usernameField && !passwordField) {
    // 字段未找到，稍后重试
    setTimeout(autoFillKintoneLogin, 300);
    return;
  }

  // 填充用户名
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

  // 填充密码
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

  // 等待所有字段填充完成后，自动点击提交按钮
  setTimeout(() => {
    // 查找登录按钮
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

// kintone二段认证页面自动填充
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

  // 尝试多种选择器查找OTP输入框
  const otpField = document.querySelector('input[name="tfaPassword"]') ||
                   document.querySelector('input#tfaPassword-\\:2-text') ||
                   document.querySelector('input[maxlength="6"][autocomplete="off"]');

  if (!otpField) {
    console.log('kintone OTP field not found, retrying...');
    // OTP字段未找到，稍后重试（最多重试10次）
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

  // 重置重试计数
  autoFillKintoneOTP.retryCount = 0;
  console.log('kintone OTP field found:', otpField);

  try {
    // 生成TOTP
    console.log('kintone OTP secret length:', config.otpSecret.length);
    console.log('kintone OTP secret (first 10 chars):', config.otpSecret.substring(0, 10) + '...');

    const { otp, secondsRemaining } = await window.generateTOTP(config.otpSecret);

    console.log(`Generated kintone OTP: ${otp}, expires in ${secondsRemaining}s`);

    // 如果剩余时间少于3秒，等待新的OTP
    if (secondsRemaining < 3) {
      setTimeout(autoFillKintoneOTP, (secondsRemaining + 1) * 1000);
      return;
    }

    // 填充OTP
    if (inputValueSetter) {
      inputValueSetter.call(otpField, otp);
    } else {
      otpField.value = otp;
    }
    otpField.dispatchEvent(new Event('input', { bubbles: true }));
    otpField.dispatchEvent(new Event('change', { bubbles: true }));

    console.log('kintone OTP code filled');

    // 自动点击提交按钮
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

// 检查并执行kintone自动填充
function checkAndAutoFillKintone() {
  const hostname = window.location.hostname;

  // 检查是否是kintone登录页面
  if (!hostname.includes('cybozu.com')) {
    return;
  }

  // 首先检查是否有OTP输入框（最高优先级）
  const otpField = document.querySelector('input[name="tfaPassword"]') ||
                   document.querySelector('input#tfaPassword-\\:2-text');

  if (otpField) {
    console.log('kintone OTP page detected immediately');
    setTimeout(autoFillKintoneOTP, 500);
    return;
  }

  // 检测是否是登录页面
  const usernameField = document.querySelector('input[name="username"]');
  const passwordField = document.querySelector('input[name="password"]');

  if (usernameField || passwordField) {
    console.log('kintone login page detected');
    setTimeout(autoFillKintoneLogin, 500);
  } else {
    // 可能是登录流程的其他页面，继续检查
    console.log('kintone page detected, will continue checking for OTP field...');
  }
}

// 监听页面DOM变化，检测OTP页面出现
function observeKintonePageChanges() {
  const hostname = window.location.hostname;

  // 只在kintone页面上监听
  if (!hostname.includes('cybozu.com')) {
    return;
  }

  console.log('Starting kintone page observer on:', window.location.href);

  let otpDetected = false;

  // 创建MutationObserver监听DOM变化
  const observer = new MutationObserver((mutations) => {
    // 避免重复检测
    if (otpDetected) return;

    // 检查是否出现了OTP输入框
    const otpField = document.querySelector('input[name="tfaPassword"]') ||
                     document.querySelector('input#tfaPassword-\\:2-text') ||
                     document.querySelector('input[maxlength="6"][autocomplete="off"]');

    if (otpField && isKintoneAutoFillEnabled) {
      console.log('kintone OTP field detected via observer:', otpField);
      otpDetected = true;
      // 断开观察器，避免重复触发
      observer.disconnect();
      setTimeout(autoFillKintoneOTP, 500);
    }
  });

  // 开始观察整个body的变化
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

// 在页面加载时执行kintone自动填充检查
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