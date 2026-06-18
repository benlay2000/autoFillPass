# 配置指南 (Configuration Guide)

## 在代码中直接配置账号信息

你现在可以直接在 `content.js` 文件中配置账号信息，而不需要通过前端界面填入。

### 配置位置

打开 `content.js` 文件，在第15-27行找到以下配置：

```javascript
// Freee配置 - 通过扩展弹窗(popup)填入，保存在 chrome.storage
let freeeConfig = {
  username: '',  // 在扩展弹窗中填入你的Freee用户名
  password: '',  // 在扩展弹窗中填入你的Freee密码
  otpSecret: ''  // 在此填入你的Freee OTP密钥 (Base32)
};

// AWS配置 - 直接在代码中配置
let awsConfig = {
  username: '',  // 在此填入你的AWS用户名/邮箱
  password: '',  // 在此填入你的AWS密码
  otpSecret: ''  // 在此填入你的AWS MFA密钥 (Base32)
};
```

### 如何配置

1. **Freee账号**：
   - `username`: 填入你的Freee登录邮箱
   - `password`: 填入你的Freee登录密码
   - `otpSecret`: 填入你的Freee两步验证密钥（Base32格式）

2. **AWS账号**：
   - `username`: 填入你的AWS登录邮箱
   - `password`: 填入你的AWS登录密码
   - `otpSecret`: 填入你的AWS MFA密钥（Base32格式）

### 如何获取OTP密钥

**Freee:**
1. 登录Freee账号
2. 进入安全设置
3. 启用两步验证时会显示一个二维码
4. 点击"无法扫描二维码？"查看文本密钥
5. 复制Base32格式的密钥（通常是大写字母和数字，不含空格）

**AWS:**
1. 登录AWS控制台
2. 进入IAM -> Security Credentials
3. 启用MFA时选择"Virtual MFA device"
4. 点击"Show secret key"查看密钥
5. 复制Base32格式的密钥

### 配置优先级

- **代码配置** 会作为默认值
- 如果通过前端界面填入了配置，**前端配置会覆盖代码配置**
- 这样你可以：
  - 在代码中设置常用账号
  - 通过前端临时切换到其他账号

### 使用方法

配置完成后：
1. 重新加载Chrome扩展
2. 访问对应的登录页面：
   - Freee: `https://secure.freee.co.jp/sessions/new`
   - AWS: `https://signin.aws.amazon.com/`
3. 扩展会自动填充并登录

### 开关控制

即使配置了账号信息，你仍然可以通过扩展弹窗中的开关来控制：
- ✅ **Freee 自动登录** - 启用/禁用Freee自动登录
- ✅ **AWS 自动登录** - 启用/禁用AWS自动登录

## ⚠️ 安全警告

**重要提示：**

1. **敏感信息暴露风险**
   - 账号密码以明文形式存储在代码中
   - 任何能访问你电脑的人都可以看到这些信息
   - 不要将包含密码的代码分享给他人或上传到公开仓库

2. **建议的安全实践**
   - 使用专用于开发/测试的账号
   - 定期更换密码
   - 启用账号的其他安全功能（如登录通知）
   - 考虑使用环境变量或加密存储（需要额外开发）

3. **Git注意事项**
   - 建议将 `content.js` 添加到 `.gitignore`
   - 或创建 `content.config.js` 专门存储配置，并加入 `.gitignore`
   - 提供 `content.config.example.js` 作为配置模板

## 示例

### Freee配置示例
```javascript
let freeeConfig = {
  username: 'user@example.com',
  password: 'MySecurePassword123',
  otpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
};
```

### AWS配置示例
```javascript
let awsConfig = {
  username: 'admin@company.com',
  password: 'AWSPassword456',
  otpSecret: 'KBSWY3DPEHPK3PXPKBSWY3DPEHPK3PXP'
};
```

## 故障排除

### 登录失败
1. 检查用户名和密码是否正确
2. 确认OTP密钥格式正确（Base32，无空格）
3. 查看浏览器控制台是否有错误信息
4. 尝试手动登录一次，确认账号可用

### OTP验证失败
1. 确认OTP密钥是正确的Base32格式
2. 检查系统时间是否准确（OTP基于时间生成）
3. 尝试重新设置两步验证并获取新密钥

### 配置未生效
1. 确保修改后重新加载了扩展
2. 检查对应功能的开关是否开启
3. 清除浏览器缓存后重试
