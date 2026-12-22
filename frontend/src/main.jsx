import React from 'react'
import ReactDOM from 'react-dom/client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import App from './App'
import './index.css'

const googleClientId =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '964718439815-khi9p4vkuo5000j08p20s5l5hcvo5t08.apps.googleusercontent.com';

ReactDOM.createRoot(document.getElementById('app')).render(
  <React.StrictMode>
    <GoogleOAuthProvider clientId={googleClientId}>
      <App />
    </GoogleOAuthProvider>
  </React.StrictMode>,
)
