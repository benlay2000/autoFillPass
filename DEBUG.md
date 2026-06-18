# 调试指南

## 问题：点击"连接Gmail"按钮无反应

### 排查步骤：

1. **查看后台服务日志**
   - 在Chrome扩展管理页面 (chrome://extensions/)
   - 找到你的扩展
   - 点击"检查视图" → "service worker"
   - 在打开的控制台查看日志

2. **查看弹出窗口日志**
   - 右键点击扩展图标
   - 选择"检查弹出式窗口"
   - 查看控制台日志

3. **常见错误及解决方案**

### 错误1: OAuth2 not granted or revoked
**原因**: 扩展ID与Google Cloud Console中配置的不匹配
**解决方案**:
1. 复制扩展管理页面显示的扩展ID
2. 访问 [Google Cloud Console](https://console.cloud.google.com/)
3. 找到你的OAuth 2.0客户端ID
4. 编辑客户端，更新"已授权的JavaScript来源"：
   - 添加: `chrome-extension://你的扩展ID`

### 错误2: Invalid client_id
**原因**: manifest.json中的client_id不正确
**解决方案**:
1. 确认client_id格式正确（应该以.apps.googleusercontent.com结尾）
2. 确认此client_id类型是"Chrome应用"而不是"Web应用"

### 错误3: Permission denied
**原因**: Gmail API未启用
**解决方案**:
1. 访问Google Cloud Console
2. 在"API和服务" → "库"中搜索Gmail API
3. 确保Gmail API已启用

### 错误4: Redirect URI mismatch
**原因**: OAuth配置问题
**解决方案**:
1. 在Google Cloud Console中
2. 编辑OAuth 2.0客户端
3. 确保应用类型是"Chrome扩展程序"
4. 确保扩展ID正确

## 完整的OAuth设置流程

1. **创建新的OAuth客户端**（如果当前的不工作）
   ```
   1. 访问 https://console.cloud.google.com/
   2. 选择项目或创建新项目
   3. 启用Gmail API
   4. 创建凭据 → OAuth客户端ID
   5. 应用类型：Chrome扩展程序
   6. 输入扩展ID（从chrome://extensions/获取）
   7. 复制生成的客户端ID
   ```

2. **更新manifest.json**
   ```json
   "oauth2": {
     "client_id": "新的客户端ID.apps.googleusercontent.com",
     "scopes": ["https://www.googleapis.com/auth/gmail.readonly"]
   }
   ```

3. **重新加载扩展**
   - 在chrome://extensions/页面
   - 点击扩展的刷新按钮

4. **测试授权**
   - 点击扩展图标
   - 点击"连接Gmail"
   - 应该弹出Google授权窗口

## 查看详细错误信息

在后台服务的控制台中，你应该能看到类似这样的日志：
- "Received checkAuth request" - 表示按钮点击被接收
- "Getting auth token..." - 开始获取授权
- "Auth error: ..." - 具体的错误信息
- "Auth token obtained successfully" - 授权成功

如果没有看到任何日志，说明：
1. 扩展没有正确加载
2. background.js有语法错误
3. manifest.json配置有问题

## 快速测试

在service worker控制台中运行：
```javascript
chrome.identity.getAuthToken({ interactive: true }, (token) => {
  console.log('Token:', token);
  console.log('Error:', chrome.runtime.lastError);
});
```

这会直接测试OAuth授权流程。