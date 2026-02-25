const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const methodOverride = require('method-override');
const path = require('path');

require('dotenv').config();

// Connect to DB
const connectMongo = require('./db/mongo');     // for user
const { initSQLite } = require('./db/sqlite');  // for links

// Controllers
const userController = require('./controllers/userController');
const movieController = require('./controllers/movieController');
const linkController = require('./controllers/linkController');

// Auth middlewares
const { isAuthenticated, isAdmin } = require('./middleware/auth');
const { alreadyLoggedIn } = require('./middleware/auth');

const app = express();

async function startServer() {
  try {
    await connectMongo();
    console.log("Mongo connected.");
    await initSQLite();
    console.log("SQLite connected.");

    app.use(session({
      secret: process.env.SESSION_SECRET || 'secret',
      resave: false,
      saveUninitialized: false
    }));

    app.use(bodyParser.urlencoded({ extended: true }));
    app.use(bodyParser.json());
    app.use(methodOverride('_method'));

    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'client', 'views'));
    app.use(express.static(path.join(__dirname, 'client', 'public')));

    // Routes

    // Home
    app.get('/', (req, res) => {
      res.render('index', {
        userEmail: req.session.userEmail || null,
        userName: req.session.userName || null,
        isAdmin: req.session.isAdmin || false
      });
    });

    // Register
    app.get('/register', alreadyLoggedIn, userController.getRegister);
    app.post('/register', userController.postRegister);

    // Login
    app.get('/login', alreadyLoggedIn, userController.getLogin);
    app.post('/login', userController.postLogin);

    // Logout
    app.get('/logout', userController.logout);

    // Search / Movies
    app.get('/search', isAuthenticated, movieController.search);
    app.get('/movie/:imdbID', isAuthenticated, movieController.movieDetails);

    // Favorites
    app.post('/favorites/add', isAuthenticated, movieController.addFavorite);
    app.post('/favorites/remove', isAuthenticated, movieController.removeFavorite);
    app.get('/favorites', isAuthenticated, movieController.getFavorites);

    // Link management
    // Create a new link
    app.post('/movie/:movieId/links', isAuthenticated, linkController.createLink);
    // Update link
    app.post('/movie/:movieId/links/:linkId/update', isAuthenticated, linkController.updateLink);
    // Delete link
    app.post('/movie/:movieId/links/:linkId/delete', isAuthenticated, linkController.deleteLink);
    // Click link (increments clicks, redirects to URL)
    app.get('/movie/:movieId/link/:linkId/click', linkController.clickLink);

    // Public links page
    app.get('/publicLinks', linkController.getPublicLinks);

        // Link rating
    app.post('/movie/:movieId/links/:linkId/rate', isAuthenticated, linkController.rateLink);

    // Link unrate
    app.post('/movie/:movieId/links/:linkId/unrate', isAuthenticated, linkController.unrateLink);
    // Admin page
    app.get('/admin', isAuthenticated, isAdmin, linkController.getAdmin);
    app.post('/admin/deletePublicLink', isAuthenticated, isAdmin, linkController.deletePublicLink);

    // Start
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });
  } catch (err) {
    console.error("Error starting server:", err);
    process.exit(1);
  }
}

startServer();
