module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Reanimated 4 délègue les worklets à react-native-worklets : ce plugin doit
    // rester le DERNIER de la liste.
    plugins: ['react-native-worklets/plugin'],
  };
};
