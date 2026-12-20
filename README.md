# Elite BGS

A website to track the background simulation in Elite Dangerous

Elite BGS records the state of factions, systems, stations and conflicts in the Elite Dangerous background simulation, using data that players share through [EDDN](https://github.com/EDCD/EDDN), and keeps the full history.

## Elite BGS API

For ultimate immersion and BGS control, we require not only the latest data but also historical ones. The Elite BGS API stores information which changes regularly in a historical format. Thus, one can always look up the events that led to the current Civil War, for instance.

The API is read-only, free to use and needs no key. It is described by an [OpenAPI 3.1 specification](openapi/openapi.yaml), served at `/api/ebgs/v6/openapi.json` with a browsable reference at `/api/ebgs/v6/docs`. It follows Semantic Versioning: the major version is in the path, and every response carries the full version in an `API-Version` header. This is version 6; the original Elite BGS API (v5) is not served. See the [API changelog](openapi/CHANGELOG.md).

## Contributing

If you find a bug, please create an issue in the issue tracker in Github, properly detailing the bug and reproduction steps.

If you are willing to contribute to the project, read the [local environment setup instructions](CONTRIBUTING.md), and please work on a fork and create a pull request.

## Credits

For the CMDRs by a CMDR. Created by [CMDR Garud](https://forums.frontier.co.uk/member.php/136073-Garud) for an awesome gaming community. 
Special mention for the awesome group I am in, [Knights of Karma](http://knightsofkarma.com/), whose members had to put up with me making no contribution during development. And last but not least, [CMDR Blood Drunk](https://forums.frontier.co.uk/member.php/125031-Blood-Drunk), for making me MEAN and guiding me through all the troubles faced by me at all odd times!

## License

Developed under [Apache License 2.0](https://choosealicense.com/licenses/apache-2.0/).
