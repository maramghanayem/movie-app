const { getDB } = require('../db/sqlite');
const axios = require('axios');
require('dotenv').config();

const OMDB_API_KEY = process.env.OMDB_API_KEY || 'b80c5beb';
const BASE_URL = 'https://www.omdbapi.com/';

/**
 * Utility to recalc average rating for a link
 */
async function recalcLinkAverage(linkId) {
  const db = getDB();
  // fetch all reviews for linkId
  const reviews = await db.all(`SELECT rating FROM linkReviews WHERE linkId = ?`, [linkId]);
  if (!reviews || reviews.length === 0) {
    // no reviews => avg = 0
    await db.run(`UPDATE links SET avgRating = 0 WHERE id = ?`, [linkId]);
    return;
  }
  const sum = reviews.reduce((acc, r) => acc + (r.rating || 0), 0);
  const avg = sum / reviews.length;
  // update links.avgRating
  await db.run(`UPDATE links SET avgRating = ? WHERE id = ?`, [avg, linkId]);
}

/**
 * CREATE a link
 * POST /movie/:movieId/links
 */
exports.createLink = async (req, res) => {
  const db = getDB();
  const { movieId } = req.params;
  const { linkName, url, description, isPublic } = req.body;
  const userEmail = req.session.userEmail;

  const isPublicVal = (isPublic === 'on' || isPublic === '1') ? 1 : 0;

  // Insert link
  const result = await db.run(`
    INSERT INTO links (userEmail, movieId, linkName, url, description, isPublic, clicks, avgRating)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0)
  `,
  [userEmail, movieId, linkName, url, description, isPublicVal]);

  res.redirect(`/movie/${movieId}`);
};

/**
 * UPDATE a link (owner or admin).
 * POST /movie/:movieId/links/:linkId/update
 * We don't store rating/review in the 'links' table anymore.
 */
exports.updateLink = async (req, res) => {
  const db = getDB();
  const { movieId, linkId } = req.params;
  const { linkName, url, description, isPublic } = req.body;
  const userEmail = req.session.userEmail;
  
  const isPublicVal = (isPublic === 'on' || isPublic === '1') ? 1 : 0;

  // Check link
  const link = await db.get(`SELECT * FROM links WHERE id = ?`, [linkId]);
  if (!link) {
    return res.status(404).send('Link not found');
  }
  if (link.userEmail !== userEmail && !req.session.isAdmin) {
    return res.status(403).send('Cannot edit link you do not own.');
  }

  // Update
  await db.run(`
    UPDATE links
    SET linkName = ?, url = ?, description = ?, isPublic = ?
    WHERE id = ?
  `,
  [linkName, url, description, isPublicVal, linkId]);

  res.redirect(`/movie/${movieId}`);
};

/**
 * DELETE a link (owner or admin)
 * POST /movie/:movieId/links/:linkId/delete
 */
exports.deleteLink = async (req, res) => {
  const db = getDB();
  const { movieId, linkId } = req.params;
  const userEmail = req.session.userEmail;

  const link = await db.get(`SELECT * FROM links WHERE id = ?`, [linkId]);
  if (!link) {
    return res.status(404).send('Link not found');
  }
  if (link.userEmail !== userEmail && !req.session.isAdmin) {
    return res.status(403).send('Cannot delete link you do not own.');
  }

  // Also delete all linkReviews for that link
  await db.run(`DELETE FROM linkReviews WHERE linkId = ?`, [linkId]);
  // Then delete link
  await db.run(`DELETE FROM links WHERE id = ?`, [linkId]);

  res.redirect(`/movie/${movieId}`);
};

/**
 * INCREMENT CLICKS + REDIRECT
 * GET /movie/:movieId/link/:linkId/click
 */
exports.clickLink = async (req, res) => {
  const db = getDB();
  const { movieId, linkId } = req.params;

  await db.run(`UPDATE links SET clicks = clicks + 1 WHERE id = ?`, [linkId]);

  const link = await db.get(`SELECT * FROM links WHERE id = ?`, [linkId]);
  if (!link) {
    return res.status(404).send('Link not found.');
  }

  // fix protocol if missing
  let outUrl = link.url.trim();
  if (!/^https?:\/\//i.test(outUrl)) {
    outUrl = 'http://' + outUrl;
  }

  return res.redirect(outUrl);
};

/**
 * CREATE/UPDATE a user's rating+review for a link
 * POST /movie/:movieId/links/:linkId/rate
 * - user can only change their own rating
 * - compute new average rating for the link
 */
exports.rateLink = async (req, res) => {
  const db = getDB();
  const { movieId, linkId } = req.params;
  const userEmail = req.session.userEmail;
  const { rating, review } = req.body;

  // Check link exists
  const link = await db.get(`SELECT * FROM links WHERE id = ?`, [linkId]);
  if (!link) {
    return res.status(404).send('Link not found');
  }
  // rating must be a float
  let r = parseFloat(rating) || 0;
  let rev = review || '';

  // Check if user has an existing row in linkReviews
  let existingReview = await db.get(`
    SELECT * FROM linkReviews
    WHERE linkId = ? AND userEmail = ?
  `, [linkId, userEmail]);

  if (existingReview) {
    // update
    await db.run(`
      UPDATE linkReviews
      SET rating = ?, review = ?, updatedAt = DATETIME('now')
      WHERE id = ?
    `, [r, rev, existingReview.id]);
  } else {
    // insert
    await db.run(`
      INSERT INTO linkReviews (linkId, userEmail, rating, review, updatedAt)
      VALUES (?, ?, ?, ?, DATETIME('now'))
    `, [linkId, userEmail, r, rev]);
  }

  // Recalc average
  await recalcLinkAverage(linkId);

  res.redirect(`/movie/${movieId}`);
};

/**
 * DELETE a user's rating
 * POST /movie/:movieId/links/:linkId/unrate
 */
exports.unrateLink = async (req, res) => {
  const db = getDB();
  const { movieId, linkId } = req.params;
  const userEmail = req.session.userEmail;

  await db.run(`
    DELETE FROM linkReviews
    WHERE linkId = ? AND userEmail = ?
  `, [linkId, userEmail]);

  // Recalc average
  await recalcLinkAverage(linkId);

  res.redirect(`/movie/${movieId}`);
};

/**
 * GET /publicLinks
 * Paginated display of public links, sorted by avgRating or clicks.
 * Query params:
 *   ?sort=rating|clicks
 *   ?perPage=5|10|...
 *   ?page=1|2|3...
 */
exports.getPublicLinks = async (req, res) => {
  const db = getDB();
  const userEmail = req.session.userEmail || null;
  const userName = req.session.userName || null;
  const isAdmin = req.session.isAdmin || false;

  // 1) read query params
  const sort = req.query.sort || 'rating'; // or 'clicks'
  const perPage = parseInt(req.query.perPage) || 5;
  let page = parseInt(req.query.page) || 1;
  if (page < 1) page = 1;

  // 2) figure out total count of public links
  const rowCount = await db.get(`SELECT COUNT(*) as cnt FROM links WHERE isPublic=1`);
  const totalCount = rowCount.cnt || 0;

  // 3) figure out how to sort
  let orderBy = 'avgRating DESC';
  if (sort === 'clicks') {
    orderBy = 'clicks DESC';
  }
  // 4) totalPages
  const totalPages = Math.ceil(totalCount / perPage);
  if (page > totalPages && totalPages > 0) page = totalPages;

  // 5) offset
  const offset = (page - 1) * perPage;

  // 6) fetch links with limit + offset
  const links = await db.all(`
    SELECT * FROM links
    WHERE isPublic=1
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `, [perPage, offset]);

  // For each link, gather reviews
  const linkReviewMap = {};
  const userReviewMap = {};

  for (let link of links) {
    const allReviews = await db.all(`
      SELECT userEmail, rating, review
      FROM linkReviews
      WHERE linkId = ?
    `, [link.id]);

    linkReviewMap[link.id] = allReviews;
    if (userEmail) {
      const myRev = allReviews.find(r => r.userEmail === userEmail);
      if (myRev) {
        userReviewMap[link.id] = myRev;
      }
    }
  }

  // fetch minimal movie info
  const movieMap = {};
  for (let link of links) {
    if (!movieMap[link.movieId]) {
      try {
        const resp = await axios.get(`${BASE_URL}?apikey=${OMDB_API_KEY}&i=${link.movieId}`);
        if (resp.data && resp.data.Response !== 'False') {
          movieMap[link.movieId] = {
            Title: resp.data.Title,
            Poster: resp.data.Poster,
            Year: resp.data.Year
          };
        }
      } catch (err) {
        console.error(err);
        movieMap[link.movieId] = null;
      }
    }
  }

  res.render('publicLinks', {
    userEmail,
    userName,
    isAdmin,
    links,
    linkReviewMap,
    userReviewMap,
    movieMap,
    sort,
    page,
    perPage,
    totalPages,
    totalCount
  });
};

/**
 * GET /admin
 * Show top 20 links by clicks. Admin can remove them or do anything. 
 * We'll still show avgRating, but it's not as crucial.
 */
exports.getAdmin = async (req, res) => {
  const db = getDB();
  const links = await db.all(`SELECT * FROM links ORDER BY clicks DESC LIMIT 20`);

  // fetch minimal movie info
  const movieMap = {};
  for (let link of links) {
    if (!movieMap[link.movieId]) {
      try {
        const resp = await axios.get(`${BASE_URL}?apikey=${OMDB_API_KEY}&i=${link.movieId}`);
        if (resp.data && resp.data.Response !== 'False') {
          movieMap[link.movieId] = {
            Title: resp.data.Title,
            Poster: resp.data.Poster
          };
        }
      } catch (err) {
        console.error(err);
        movieMap[link.movieId] = null;
      }
    }
  }

  res.render('admin', {
    userEmail: req.session.userEmail,
    userName: req.session.userName,
    isAdmin: req.session.isAdmin || false,
    links,
    movieMap
  });
};

/**
 * POST /admin/deletePublicLink
 */
exports.deletePublicLink = async (req, res) => {
  const db = getDB();
  const { linkId } = req.body;

  // also remove linkReviews
  await db.run(`DELETE FROM linkReviews WHERE linkId = ?`, [linkId]);
  // remove link
  await db.run(`DELETE FROM links WHERE id = ? AND isPublic=1`, [linkId]);

  return res.redirect('/admin');
};
