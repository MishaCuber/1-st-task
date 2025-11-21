import express from 'express';
import session from 'express-session';
import dotenv from 'dotenv';
import fetch from 'node-fetch';
import path from 'path';
import { fileURLToPath } from 'url';
import pkg from 'pipedrive';
const { OAuth2 } = pkg;


dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false } // Set to true if using HTTPS
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files for the iframe
app.use('/pipedrive-ui', express.static(path.join(__dirname, 'public')));

// Initialize Pipedrive OAuth
const oauth2 = new OAuth2({
  clientId: process.env.PIPEDRIVE_CLIENT_ID,
  clientSecret: process.env.PIPEDRIVE_CLIENT_SECRET,
  redirectUri: process.env.PIPEDRIVE_REDIRECT_URI
});

// 1. Route to initiate OAuth flow
app.get('/auth/pipedrive', (req, res) => {
  const authUrl = oauth2.authorizationCode.authorizeURL({
    redirect_uri: process.env.PIPEDRIVE_REDIRECT_URI,
    scope: 'deals:full contacts:full'
  });
  res.redirect(authUrl);
});

// 2. OAuth Callback Handler
app.get('/auth/pipedrive/callback', async (req, res) => {
  try {
    const { code } = req.query;
    
    if (!code) {
      return res.status(400).send('Authorization code not found.');
    }

    // Exchange the code for an access token
    const { token } = await oauth2.authorizationCode.getToken({ code });
    
    // Store the access token and API domain in session
    req.session.accessToken = token.access_token;
    req.session.apiDomain = token.api_domain;
    
    // Redirect back to the form
    res.redirect('/pipedrive-ui/index.html?auth=success');
  } catch (error) {
    console.error('OAuth Callback Error:', error);
    res.status(500).send('Authentication failed.');
  }
});

// 3. Middleware to check authentication for API routes
app.use('/api/*', (req, res, next) => {
  if (!req.session.accessToken) {
    return res.status(401).json({ error: 'Not authenticated. Please reload the form.' });
  }
  next();
});

// 4. API Endpoint to create a deal
app.post('/api/create-deal', async (req, res) => {
  const { accessToken, apiDomain } = req.session;
  const payload = req.body;

  try {
    // Helper function to make API calls to Pipedrive
    const pipedriveApiCall = async (endpoint, options = {}) => {
      const url = `${apiDomain}/v1${endpoint}${endpoint.includes('?') ? '&' : '?'}api_token=${accessToken}`;
      const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...options.headers },
        ...options
      });
      return response.json();
    };

    // Find or create a Person
    let personId = null;
    const searchTerm = payload.email || payload.phone || `${payload.firstName} ${payload.lastName}`.trim();
    
    if (searchTerm) {
      // Search for existing person
      const searchData = await pipedriveApiCall(`/persons/search?term=${encodeURIComponent(searchTerm)}&fields=name,email,phone`);
      
      if (searchData.data && searchData.data.items && searchData.data.items.length > 0) {
        personId = searchData.data.items[0].item.id;
      } else {
        // Create new person
        const personPayload = {
          name: `${payload.firstName} ${payload.lastName}`.trim(),
          email: payload.email ? [{ value: payload.email, primary: true, label: 'work' }] : [],
          phone: payload.phone ? [{ value: payload.phone, primary: true, label: 'work' }] : []
        };
        
        const personData = await pipedriveApiCall('/persons', {
          method: 'POST',
          body: JSON.stringify(personPayload)
        });
        
        personId = personData.data.id;
      }
    }

    // Create the Deal
    const dealPayload = {
      title: `${payload.jobType || 'Job'} - ${payload.firstName} ${payload.lastName}`.trim(),
      person_id: personId,
      status: 'open',
      expected_close_date: payload.startDate || undefined,
      value: 0,
      currency: 'USD'
    };

    const dealData = await pipedriveApiCall('/deals', {
      method: 'POST',
      body: JSON.stringify(dealPayload)
    });

    if (!dealData.success) {
      throw new Error(dealData.error || 'Failed to create deal');
    }

    const dealId = dealData.data.id;

    // Create a Note for the deal
    const noteLines = [
      `Phone: ${payload.phone || 'N/A'}`,
      `Email: ${payload.email || 'N/A'}`,
      `Address: ${[payload.address, payload.city, payload.state, payload.zip].filter(Boolean).join(', ')}`,
      `Area: ${payload.area || 'N/A'}`,
      `Job Type: ${payload.jobType || 'N/A'}`,
      `Job Source: ${payload.jobSource || 'N/A'}`,
      `Start: ${payload.startDate || ''} ${payload.startTime || ''}`,
      `End: ${payload.endTime || ''}`,
      `Description: ${payload.jobDescription || 'N/A'}`
    ].join('\n');

    await pipedriveApiCall('/notes', {
      method: 'POST',
      body: JSON.stringify({
        content: noteLines,
        deal_id: dealId
      })
    });

    res.json({ success: true, dealId, personId });
  } catch (error) {
    console.error('API Error:', error);
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// 5. Simple route to check if user is authenticated
app.get('/api/check-auth', (req, res) => {
  if (req.session.accessToken) {
    res.json({ authenticated: true });
  } else {
    res.status(401).json({ authenticated: false });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://localhost:${PORT}`);
});