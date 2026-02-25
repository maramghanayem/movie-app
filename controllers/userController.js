const User = require('../models/User');
const fs = require('fs');
const path = require('path');
const USERS_FAVS_PATH = path.join(__dirname, '..', 'UsersFavorites.json');

// Helpers
function readUserFavorites() {
  if (!fs.existsSync(USERS_FAVS_PATH)) {
    fs.writeFileSync(USERS_FAVS_PATH, JSON.stringify({}));
  }
  return JSON.parse(fs.readFileSync(USERS_FAVS_PATH, 'utf-8'));
}

function writeUserFavorites(data) {
  fs.writeFileSync(USERS_FAVS_PATH, JSON.stringify(data, null, 2));
}

// Registration validations
function validateRegisterFields({ firstName, email, password, confirmPassword }) {
  if (!firstName || !email || !password || !confirmPassword) {
    return 'All fields are required.';
  }
  if (firstName.length > 50) {
    return 'Name must be <= 50 chars';
  }
  if (password.length < 6 || password.length > 15) {
    return 'Password length must be 6-15.';
  }
  // Must contain uppercase, lowercase, digit
  const uppercaseRegex = /[A-Z]/;
  const lowercaseRegex = /[a-z]/;
  const digitRegex = /[0-9]/;
  if (!uppercaseRegex.test(password) || !lowercaseRegex.test(password) || !digitRegex.test(password)) {
    return 'Password must include uppercase, lowercase, and a digit.';
  }
  // Email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return 'Invalid email format.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null; // valid
}

exports.getRegister = (req, res) => {
  res.render('register', {
    error: null,
    userEmail: req.session.userEmail || null
  });
};

exports.postRegister = async (req, res) => {
  const { firstName, email, password, confirmPassword } = req.body;
  const error = validateRegisterFields({ firstName, email, password, confirmPassword });
  if (error) {
    return res.render('register', { error, userEmail: null });
  }

  // Check if email already in use
  let existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    return res.render('register', {
      error: 'User with this email already exists.',
      userEmail: null
    });
  }

  // In real usage, you should hash the password, e.g. using bcrypt
  const newUser = new User({
    firstName,
    email: email.toLowerCase(),
    password
  });
  await newUser.save();

  // Also ensure favorites file has an entry for this user
  let favorites = readUserFavorites();
  if (!favorites[newUser.email]) {
    favorites[newUser.email] = [];
  }
  writeUserFavorites(favorites);

  // redirect to login
  return res.redirect('/login');
};

exports.getLogin = (req, res) => {
  res.render('login', { error: null, userEmail: req.session.userEmail || null });
};

exports.postLogin = async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.render('login', { error: 'Please fill in all fields.', userEmail: null });
  }

  let user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res.render('login', { error: 'Invalid credentials.', userEmail: null });
  }

  // Compare password (hash in real usage)
  if (user.password !== password) {
    return res.render('login', { error: 'Invalid credentials.', userEmail: null });
  }

  // set session
  req.session.userId = user._id;
  req.session.userEmail = user.email;
  req.session.userName = user.firstName;
  req.session.isAdmin = user.isAdmin === true;

  return res.redirect('/search');
};

exports.logout = (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
};
