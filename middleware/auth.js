function isAuthenticated(req, res, next) {
    if (req.session && req.session.userId) {
      next();
    } else {
      return res.redirect('/login');
    }
  }
  
  function isAdmin(req, res, next) {
    if (req.session && req.session.isAdmin) {
      next();
    } else {
      return res.status(403).send('Admin only');
    }
  }

  function alreadyLoggedIn(req, res, next) {
    if (req.session && req.session.userEmail) {
      // The user is logged in, so redirect
      return res.redirect('/search');
    }
    // otherwise, let them continue
    next();
  }


  module.exports = { isAuthenticated, isAdmin, alreadyLoggedIn };
  