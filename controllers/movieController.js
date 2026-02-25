const axios = require('axios');
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { getDB } = require('../db/sqlite');

const USERS_FAVS_PATH = path.join(__dirname, '..', 'UsersFavorites.json');
const OMDB_API_KEY = process.env.OMDB_API_KEY || 'b80c5beb';
const BASE_URL = 'https://www.omdbapi.com/';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY; 

function readFavorites() {
  if (!fs.existsSync(USERS_FAVS_PATH)) {
    fs.writeFileSync(USERS_FAVS_PATH, JSON.stringify({}));
  }
  return JSON.parse(fs.readFileSync(USERS_FAVS_PATH, 'utf-8'));
}

function writeFavorites(favorites) {
  fs.writeFileSync(USERS_FAVS_PATH, JSON.stringify(favorites, null, 2));
}

/**
 * GET /search
 * Allows perPage=10,20,30 with a multi-fetch approach from OMDB.
 */
exports.search = async (req, res) => {
  const userEmail = req.session.userEmail;
  const userName = req.session.userName;
  const isAdmin = req.session.isAdmin || false;

  let searchQuery = req.query.title || '';
  let outerPage = parseInt(req.query.page) || 1;
  let perPage = parseInt(req.query.perPage) || 10;
  let searchResults = [];
  let totalResults = 0;
  let totalPages = 0;

  if (searchQuery) {
    try {
      // 1) get totalResults from page=1
      const firstResp = await axios.get(
        `${BASE_URL}?apikey=${OMDB_API_KEY}&s=${encodeURIComponent(searchQuery)}&page=1`
      );
      if (firstResp.data && firstResp.data.Search) {
        totalResults = parseInt(firstResp.data.totalResults) || 0;
      }

      // 2) totalPages for "outer" pagination
      totalPages = Math.ceil(totalResults / perPage);
      if (outerPage < 1) outerPage = 1;
      if (outerPage > totalPages && totalPages > 0) {
        outerPage = totalPages;
      }

      // 3) figure out how many OMDB pages needed
      const omdbPagesNeeded = perPage / 10; // 1,2,3
      const startOmdbPage = (outerPage - 1) * omdbPagesNeeded + 1;

      // 4) fetch them
      for (let i = 0; i < omdbPagesNeeded; i++) {
        const currentOmdbPage = startOmdbPage + i;
        const resp = await axios.get(
          `${BASE_URL}?apikey=${OMDB_API_KEY}&s=${encodeURIComponent(searchQuery)}&page=${currentOmdbPage}`
        );
        if (resp.data && resp.data.Search) {
          searchResults = searchResults.concat(resp.data.Search);
        }
      }
      if (searchResults.length > perPage) {
        searchResults = searchResults.slice(0, perPage);
      }

    } catch (err) {
      console.error('OMDB error:', err);
    }
  }

  res.render('search', {
    userEmail,
    userName,
    isAdmin,
    searchQuery,
    searchResults,
    page: outerPage,
    totalPages,
    perPage
  });
};

/**
 * GET /movie/:imdbID
 * - fetch full OMDB details
 * - check if user has this movie in favorites
 * - fetch all links for that movie from `links`
 * - for each link, also fetch reviews from `linkReviews`
 *   -> linkReviewMap[link.id] => array of { userEmail, rating, review }
 *   -> userReviewMap[link.id] => single object for the current user
 * - separate userLinks vs publicLinks
 */
exports.movieDetails = async (req, res) => {
  const imdbID = req.params.imdbID;
  const userEmail = req.session.userEmail;
  const userName = req.session.userName;
  const isAdmin = req.session.isAdmin || false;

  // 1) fetch movie details from OMDB
  let movieDetails = null;
  try {
    const response = await axios.get(
      `${BASE_URL}?apikey=${OMDB_API_KEY}&i=${imdbID}&plot=full`
    );
    if (response.data && response.data.Response !== 'False') {
      movieDetails = response.data;
    }
  } catch (err) {
    console.error(err);
  }

  // 2) isFavorite?
  let favorites = readFavorites();
  let userFavs = favorites[userEmail] || [];
  let isFavorite = userFavs.includes(imdbID);

  // 3) fetch all links for this movie
  const db = getDB();
  let allLinks = await db.all(`SELECT * FROM links WHERE movieId = ?`, [imdbID]);

  // 4) For each link, fetch linkReviews
  const linkReviewMap = {};
  const userReviewMap = {};
  for (let l of allLinks) {
    const reviews = await db.all(`
      SELECT userEmail, rating, review
      FROM linkReviews
      WHERE linkId = ?
    `, [l.id]);
    linkReviewMap[l.id] = reviews;
    if (userEmail) {
      let myRev = reviews.find(r => r.userEmail === userEmail);
      if (myRev) {
        userReviewMap[l.id] = myRev;
      }
    }
  }

  /**
 * Helper: fetch a YouTube trailer video ID for a given movie title
 */
async function fetchYoutubeTrailer(title) {
  if (!YOUTUBE_API_KEY) {
    console.warn('YOUTUBE_API_KEY not set. No trailer will be fetched.');
    return null;
  }

  try {
    const query = encodeURIComponent(`${title} official trailer`);
    // We'll fetch 1 result, type=video, searching in snippet
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=1&type=video&q=${query}&key=${YOUTUBE_API_KEY}`;
    
    const resp = await axios.get(url);
    const items = resp.data.items || [];
    if (items.length > 0) {
      // first item videoId
      return items[0].id.videoId;
    }
  } catch (err) {
    console.error('YouTube trailer fetch error:', err.message);
  }
  return null;
}
  // separate userLinks vs publicLinks
  let userLinks = allLinks.filter(l => l.userEmail === userEmail);
  let publicLinks = allLinks.filter(l => l.isPublic === 1 && l.userEmail !== userEmail);

  // 5) fetch trailer from YouTube if we have a valid Title
  let trailerVideoId = null;
  if (movieDetails && movieDetails.Title) {
    trailerVideoId = await fetchYoutubeTrailer(movieDetails.Title);
  }

  // pass q/page/perPage for back to search
  const q = req.query.q || '';
  const page = req.query.page || 1;
  const perPage = req.query.perPage || 10;

  res.render('movieDetails', {
    userEmail,
    userName,
    isAdmin,
    movieDetails,
    isFavorite,
    q,
    page,
    perPage,
    userLinks,
    publicLinks,
    linkReviewMap,
    userReviewMap,
    trailerVideoId // <-- pass trailer
  });
};

/**
 * POST /favorites/add
 */
exports.addFavorite = (req, res) => {
  const { imdbID } = req.body;
  const userEmail = req.session.userEmail;

  let favorites = readFavorites();
  if (!favorites[userEmail]) {
    favorites[userEmail] = [];
  }
  if (!favorites[userEmail].includes(imdbID)) {
    favorites[userEmail].push(imdbID);
  }
  writeFavorites(favorites);

  return res.redirect(`/movie/${imdbID}`);
};

/**
 * POST /favorites/remove
 */
exports.removeFavorite = (req, res) => {
  const { imdbID } = req.body;
  const userEmail = req.session.userEmail;

  let favorites = readFavorites();
  if (!favorites[userEmail]) {
    favorites[userEmail] = [];
  }
  favorites[userEmail] = favorites[userEmail].filter(id => id !== imdbID);
  writeFavorites(favorites);

  return res.redirect(`/movie/${imdbID}`);
};

/**
 * GET /favorites
 * Show user favorites with sorting by title/year/rating (IMDB rating).
 */
exports.getFavorites = async (req, res) => {
  const userEmail = req.session.userEmail;
  const userName = req.session.userName;
  const isAdmin = req.session.isAdmin || false;

  let favorites = readFavorites();
  let userFavs = favorites[userEmail] || [];
  let sortBy = req.query.sortBy || 'title';

  // retrieve from OMDB
  let favMovies = [];
  for (let id of userFavs) {
    try {
      const response = await axios.get(`${BASE_URL}?apikey=${OMDB_API_KEY}&i=${id}`);
      if (response.data && response.data.Response !== 'False') {
        favMovies.push(response.data);
      }
    } catch (err) {
      console.error(err);
    }
  }

  // sort
  favMovies.sort((a, b) => {
    if (sortBy === 'title') {
      return a.Title.localeCompare(b.Title);
    } else if (sortBy === 'year') {
      return parseInt(a.Year) - parseInt(b.Year);
    } else if (sortBy === 'rating') {
      let aR = a.imdbRating && a.imdbRating !== 'N/A' ? parseFloat(a.imdbRating) : 0;
      let bR = b.imdbRating && b.imdbRating !== 'N/A' ? parseFloat(b.imdbRating) : 0;
      return bR - aR; // desc
    }
    return 0;
  });

  res.render('favorites', {
    userEmail,
    userName,
    isAdmin,
    favMovies,
    sortBy
  });
};
