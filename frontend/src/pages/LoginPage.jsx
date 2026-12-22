import { GoogleLogin } from '@react-oauth/google';
import { jwtDecode } from 'jwt-decode';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { saveUser } from '../services/userService';

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    const user = JSON.parse(localStorage.getItem('user'));
    if (user) {
      navigate('/', { replace: true });
    }
  }, [navigate]);

  const persistUser = async (userData) => {
    localStorage.setItem('user', JSON.stringify(userData));
    window.dispatchEvent(new Event('auth-changed'));

    try {
      await saveUser(userData);
    } catch (error) {
      console.error('Error saving user:', error);
    }
  };

  const handleGoogleSuccess = async (response) => {
    const user = jwtDecode(response.credential);
    const userData = {
      id: user.email,
      name: user.name,
      email: user.email,
      picture: user.picture || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}`,
    };

    await persistUser(userData);
    navigate('/', { replace: true });
  };

  const handleLogin = async (event) => {
    event.preventDefault();

    if (!email) {
      alert('Enter your Gmail');
      return;
    }

    const userData = {
      id: email,
      name: email,
      email,
      picture: `https://ui-avatars.com/api/?name=${encodeURIComponent(email)}`,
    };

    await persistUser(userData);
    navigate('/', { replace: true });
  };

  return (
    <div className="h-screen flex items-center justify-center bg-gradient-to-br from-indigo-100 via-blue-100 to-purple-100">
      <div className="backdrop-blur-xl bg-white/70 border border-white/30 w-[380px] p-8 rounded-3xl shadow-xl">
        <div className="flex justify-center mb-8">
          <div 
            style={{ backgroundColor: 'white', borderColor: '#e5e7eb' }}
            className="border px-10 py-3 rounded-full shadow-sm transform hover:scale-105 transition-all cursor-default"
          >
            <h1 
              style={{ color: 'black' }}
              className="text-2xl font-bold text-center tracking-tight"
            >
              Welcome
            </h1>
          </div>
        </div>

        <div className="p-4" />

        <div className="flex justify-center">
          <GoogleLogin 
            onSuccess={handleGoogleSuccess} 
            onError={() => console.log('Login Failed')} 
            shape="pill"
            theme="outline"
            size="large"
          />
        </div>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-gray-200" />
          <span className="text-xs font-medium uppercase tracking-wider text-gray-400">or</span>
          <div className="h-px flex-1 bg-gray-200" />
        </div>

        <form onSubmit={handleLogin} className="space-y-3">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email to continue"
            className="w-full rounded-full border border-gray-200 bg-white/80 px-4 py-2.5 text-sm text-gray-800 outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="w-full rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            Continue with Email
          </button>
        </form>
      </div>
    </div>
  );
}
