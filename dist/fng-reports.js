/*! forms-angular 2026-12-24 */
'use strict';

formsAngular.controller('AnalysisCtrl', ['$rootScope', '$window', '$q', '$filter', '$scope', '$http', '$location', 'CssFrameworkService', 'RoutingService', 'uiGridConstants',
    function ($rootScope, $window, $q, $filter, $scope, $http, $location, CssFrameworkService, RoutingService, uiGridConstants) {
        /*jshint newcap: false */
        var firstTime = true,
            pdfPlugIn = new ngGridPdfExportPlugin({inhibitButton: true}),
            csvPlugIn = new ngGridCsvExportPlugin({inhibitButton: true});
        /*jshint newcap: true */

        angular.extend($scope, RoutingService.parsePathFunc()($location.$$path));

        // Swap @@client@@ style tokens in a report title for the app's own words (as forms-angular does for
        // labels), so one shared report can say Client to one organisation and Service User to another.  A capital
        // first letter gives title case and a trailing s the plural.  Tokens the app doesn't know are left as typed.
        function withPseudonyms(str) {
            if (typeof str !== 'string' || typeof formsAngular.pseudo !== 'function') {
                return str;
            }
            return str.replace(/@@([^@]+?)@@/g, function (match, token) {
                const plural = token.length > 1 && token.endsWith('s');
                if (plural) {
                    token = token.slice(0, -1);
                }
                try {
                    const replacement = formsAngular.pseudo(token.toLowerCase(), token[0].toUpperCase() === token[0]);
                    return typeof replacement === 'string' && replacement ? replacement + (plural ? 's' : '') : match;
                } catch (e) {
                    return match;
                }
            });
        }

        $scope.reportSchema = {};
        $scope.gridOptions = {
            enableFiltering: false,
            data: 'report',
            columnDefs: $scope.reportSchema.columnDefs,
            showColumnMenu: true,
            enableRowHeaderSelection: false,
            reallyShowFooter: false,   // this determines whether it is actually displayed or not
            showTotals: true,
            enableColumnResizing: true,
            footerRowHeight: 65,
            multiSelect: false,
            plugins: [pdfPlugIn, csvPlugIn],
            onRegisterApi: function (gridApi) {
                $scope.gridApi = gridApi;
                $scope.gridOptions.plugins.forEach(function (p) {
                    p.init($scope, gridApi.grid, null);
                });
                gridApi.selection.on.rowSelectionChanged($scope, function afterSelectionChange(rowItem, event) {
                    var url = $scope.reportSchema.drilldown;
                    if (url) {
                        if (typeof url === 'string') {
                            // See if we are in an A tag, in which case we don't need to do anything
                            let inATag = event.target.tagName === 'A';
                            let elm = event.target;
                            do {
                                elm = elm.parentElement;
                                inATag = (elm && elm.tagName === 'A');
                            } while (elm && !inATag && elm !== rowItem);
                            if (!inATag) {
                                url = RoutingService.buildUrl(url.replace(/\|.+?\|/g, function (match) {
                                    var param = match.slice(1, -1),
                                        isParamTest = /\((.+)\)/.exec(param);
                                    if (isParamTest) {
                                        var instructions = $scope.reportSchema.params[isParamTest[1]];
                                        if (instructions && $scope.record) {
                                            $scope.param = $scope.record[isParamTest[1]];
                                            if (instructions.conversionExpression) {
                                                return $scope.$eval(instructions.conversionExpression);
                                            } else {
                                                return instructions.value;
                                            }
                                        } else {
                                            if ($scope.reportSchema.params[isParamTest[1]]) {
                                                return $scope.reportSchema.params[isParamTest[1]].value || '';
                                            } else {
                                                console.error('No value for ' + isParamTest[1]);
                                                return 'ERR';
                                            }
                                        }
                                    } else {
                                        return rowItem.entity[param];
                                    }
                                }));
                                window.location = url;
                            }
                        } else {
                            console.error('Was expecting drilldown to be string but it was ' + typeof url + ' (' + url + ')'); // trying to track down Sentry 3037641567
                        }
                    }
                });
            },
            appScopeProvider: {
                http: function($event, method, url) {
                    /*
                    * This allows us to make an arbitrary http request from a cell template. Example:
                    * <div class="ui-grid-cell-contents">
                    *   <button class="btn btn-small" data-ng-click="grid.appScope.http($event, 'GET', '/apix/queue/cancel/:id')" data-id="{{COL_FIELD}}" data-disable-button="true">
                    *     <span class="glyphicon glyphicon-remove"></span> Cancel
                    *   </button>
                    * </div>
                    * The value of any attribute beginning with data will replace the corresponding :attribute in the url,
                    * so in this case the :id in the url will be replaced by the value of the data-id attribute.
                    */
                    $event.currentTarget.getAttributeNames().forEach(a => {
                        if (a.startsWith('data-')) {
                            url = url.replace(`:${a.slice(5)}`, $event.currentTarget.getAttribute(a));
                        }
                    });
                    let disabledText = $event.currentTarget.getAttribute('data-disable-button');
                    if (disabledText) {
                        $event.currentTarget.setAttribute('disabled', 'disabled');
                        if (disabledText !== 'true') {
                            $event.currentTarget.innerText = disabledText;
                        }
                    }
                    var configObj = {
                        method: method,
                        url: url,
                    };
                    if (['POST', 'PUT', 'PATCH'].indexOf(method) !== -1) {
                        configObj.data = { val: $event.currentTarget.getAttribute('data-data') || {} };
                    }
                    $http(configObj)
                        .then(function(response) {
                            let refresh = $event.currentTarget.getAttribute('data-ng-refresh');
                            if (response.status === 200) {
                                if (refresh) {
                                    $scope.refreshQuery();
                                }
                            } else {
                                $scope.showError(response.statusText, 'Error');
                            }
                        });
                    $event.stopPropagation();
                }
            }
        };
        $scope.report = [];

        function parseAndHandleError(str) {
            try {
                return JSON.parse(str);
            } catch (e) {
                throw new Error(`Invalid JSON ${str}
${e.message}`);
            }
        }

        if (!$scope.reportSchemaName && $location.$$search.r) {
            switch ($location.$$search.r.slice(0, 1)) {
                case '[' :
                    $scope.reportSchema.pipeline = parseAndHandleError($location.$$search.r);
                    break;
                case '{' :
                    angular.extend($scope.reportSchema, parseAndHandleError($location.$$search.r));
                    break;
                default :
                    throw new Error('No report instructions specified');
            }
        }

        $scope.getTotalVal = function (field, filter) {
            var result = '',
                instructions = _.find($scope.reportSchema.columnDefs, function (col) {
                    return col.field === field;
                });

            if (instructions) {
                switch (instructions.totalsRow) {
                    case undefined :
                        break;
                    case '$SUM' :
                        var sum = 0;
                        for (var j = 0; j < $scope.report.length; j++) {
                            sum += $scope.report[j][field];
                        }
                        result = sum;
                        if (filter) {
                            result = $filter(filter)(result);
                        }
                        break;
                    default :
                        result = instructions.totalsRow;
                        break;
                }
            }

            return result;
        };

        $scope.$on('exportToPDF', function () {
            pdfPlugIn.createPDF();
        });

        $scope.$on('exportToCSV', function () {
            csvPlugIn.createCSV();
        });

        $scope.extractFilter = function (col, filters) {
            if (col.cellFilter) {
                var filterName;
                var filterParam;
                var paramPos = col.cellFilter.indexOf(':');
                if (paramPos === -1) {
                    filterName = col.cellFilter;
                } else {
                    filterName = col.cellFilter.slice(0, paramPos).trim();
                    filterParam = col.cellFilter.slice(paramPos + 1, 999).trim();
                    if (filterParam[0] === '\'' || filterParam[0] === '"') {
                        filterParam = filterParam.slice(1, -1);
                    }
                }
                var filter = angular.element(document.body).injector().get('$filter')(filterName.trim());
                filters[col.displayName || col.field] = {filter: filter, filterParam: filterParam};
            }
        };

        function setupParamsForm(params) {
            $scope.paramSchema = [];
            // set up parameters
            $scope.record = {};
            for (var param in params) {
                if (params.hasOwnProperty(param)) {
                    var thisPart = params[param];
                    // if noInput then this value will be inferred from another parameter
                    if (!thisPart.noInput) {
                        var newLen = $scope.paramSchema.push({
                            name: param,
                            id: 'fp_' + param,
                            label: thisPart.label || $filter('titleCase')(param),
                            type: thisPart.type || 'text',
                            required: true,
                            add: thisPart.add || undefined,
                            size: thisPart.size || (CssFrameworkService.frameWork === 'bs3' ? 'large' : 'medium')
                        });
                        if (thisPart.type === 'select') {
                            // TODO: Remove when select and select2 is modified during the restructure
                            $scope[param + '_Opts'] = thisPart.enum;
                            $scope.paramSchema[newLen - 1].options = param + '_Opts';
                        }
                    }
                    var dateTest = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3})(Z|[+ -]\d{4})$/.exec(thisPart.value);
                    if (dateTest) {
                        // a + in the URL comes back as a space
                        thisPart.value = new Date(dateTest[0].replace(' ', '+'));
                    }
                    $scope.record[param] = thisPart.value;
                }
            }
            $scope.$watch('record', function (newValue, oldValue) {
                if (oldValue !== newValue) {
                    $scope.refreshQuery();
                }
            }, true);
        }

        var container = document.querySelector('div.report-grow');
        if (container) {
            var margin = container.offsetLeft;  // let's have the same top and bottom margins as we have side margin
            var topOffset = container.offsetTop + margin;
            var header = document.querySelector('div.ui-grid-header');
            var headerHeight = header ? header.clientHeight : 31;
            var availRows = Math.floor(($window.innerHeight - topOffset - headerHeight - margin) / 30);
            angular.element(container).css('height', '' + availRows * 30 + 'px');
        }

        var navScope = $rootScope.navScope;
        navScope.items = [
            {
                fn: pdfPlugIn.createPDF,
                text: 'Save as PDF'
            },
            {
                fn: csvPlugIn.createCSV,
                text: 'Export as CSV'
            }
        ];
        navScope.contextMenu = 'Report';
        navScope.contextMenuId = 'reportMenu';
        $scope.titleWithSubstitutions = withPseudonyms($scope.reportSchema.title);

        // name the browser tab after the report (unless the app has turned off forms-angular's titles)
        $scope.$watch('titleWithSubstitutions', function (newTitle) {
            if (newTitle && formsAngular.title) {
                $window.document.title = (formsAngular.title.prefix || '') + String(newTitle).replace(/<\/?[^>]+(>|$)/g, '').trim() + (formsAngular.title.suffix || '');
            }
        });

//  inhibitRefresh can be set by a controller, for example if report data is being provided as part of the URL
        if (!$scope.inhibitRefresh) {

            $scope.refreshQuery = function () {

                // forTitle: the text is for reading (the report title).  Otherwise (menu items, which are often
                // URLs that take the param back to the server) dates must keep their full value
                function substituteParams(str, forTitle) {
                    // A date param's conversionExpression formats it for the query (often as an ISO string), which
                    // makes for an unreadable title, so dates in titles are formatted for reading instead: 1 Nov 2026,
                    // with the time if it isn't midnight
                    function dateForTitle(date) {
                        const atMidnight = date.getHours() === 0 && date.getMinutes() === 0 && date.getSeconds() === 0 && date.getMilliseconds() === 0;
                        return $filter('date')(date, atMidnight ? 'd MMM yyyy' : 'd MMM yyyy HH:mm');
                    }

                    function toTextValue(obj, conversionExpression) {
                        let retVal;
                        if (!(obj instanceof Date)) {
                            if (typeof obj === 'string') {
                                let ymd;
                                if (obj.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}[ +-]\d{4}$/)) {
                                    // a + in the URL comes back as a space
                                    obj = new Date(obj.replace(' ', '+'));
                                } else if (forTitle && obj.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/)) {
                                    // a drill-down link built in the pipeline (with $toString) has UTC dates ending in Z
                                    obj = new Date(obj);
                                } else if (forTitle && obj.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)) {
                                    // a conversionExpression of yyyy-MM-dd HH:mm, which is local time
                                    obj = new Date(obj.replace(' ', 'T'));
                                } else if (forTitle && (ymd = obj.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
                                    obj = new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10));
                                } else if (obj.match(/^\d{13}$/)) {
                                    obj = new Date(parseInt(obj, 10));
                                }
                            }
                        }
                        if (obj instanceof Date) {
                            if (forTitle) {
                                retVal = dateForTitle(obj);
                            } else if (conversionExpression) {
                                $scope.param = obj;
                                retVal = $scope.$eval(conversionExpression);
                            } else {
                                retVal = obj.toISOString();
                            }
                        } else {
                            return obj;
                        }
                        return retVal;
                    }
                    return $q(function (resolve) {
                        let promises = [];
                        str.replace(/\|.+?\|/g, function (match) {
                            var param = match.slice(1, -1);
                            // See if we have a function to run (check for brackets)
                            var hasBrackets = /(.*)\((.+)\)/.exec(param);
                            let promise;
                            if (hasBrackets) {
                                try {
                                    const paramsObj = $scope.reportSchema.params[hasBrackets[2]];
                                    const paramValue = paramsObj.value;
                                    if (hasBrackets.length > 2) {
                                        // We may have a title function to run
                                        if (hasBrackets[1] !== '') {
                                            promise = $http.get(`/api/${hasBrackets[1]}/${paramValue}/list`).then(function (response) {
                                                if (response && response.status === 200 && response.data) {
                                                    return response.data.list;
                                                } else {
                                                    return '';
                                                }
                                            });
                                        }
                                    }
                                    if (promise) {
                                        promises.push(promise);
                                    } else {
                                        promises.push(Promise.resolve(toTextValue(paramValue, paramsObj.conversionExpression)));
                                    }
                                } catch(e) {
                                    console.error(e);
                                    promises.push('Error in fng-reports: ' + e.message);
                                }
                            } else {
                                const paramsObj = $scope.reportSchema.params[param];
                                if (paramsObj) {
                                    promises.push(Promise.resolve(toTextValue(paramsObj.value, paramsObj.conversionExpression)));
                                } else {
                                    console.log('Cannot find param ' + param);
                                    promises.push(Promise.resolve('ERR'));
                                }
                            }
                            return match;
                        });
                        Promise.all(promises).then(function (results) {
                            let index = 0;
                            resolve(str.replace(/\|.+?\|/g, function () {
                                let retVal = results[index];
                                index += 1;
                                return retVal;
                            }));
                        });
                    });
                }

                var apiCall = '/api/report/' + $scope.modelName;
                var connector = '?';
                var haveUrlParams = false;
                var query = $location.$$url.match(/\?.*/);

                if ($scope.reportSchemaName) {
                    apiCall += '/' + $scope.reportSchemaName;
                } else if (query) {
                    if (firstTime) {
                        // See if we have params in the URL (rather than going through schemaName)
                        $scope.paramSchema = JSON.parse($location.search().r).params;
                        setupParamsForm($scope.paramSchema);
                    }
                    apiCall += connector + query[0].slice(1);
                    connector = '&';
                    haveUrlParams = true;
                }

                if ($scope.paramSchema) {
                    // we are using the params form
                    for (var paramVal in $scope.record) {
                        if ($scope.record.hasOwnProperty(paramVal)) {
                            var instructions = $scope.reportSchema.params[paramVal];
                            if ($scope.record[paramVal] && $scope.record[paramVal] !== '') {
                                $scope.param = $scope.record[paramVal];
                                if (instructions.conversionExpression) {
                                    $scope.param = $scope.$eval(instructions.conversionExpression);
                                }
                                apiCall += connector + paramVal + '=' + $scope.param;
                                connector = '&';
                            } else if (instructions.required) {
                                // Don't do a round trip if a required field is empty - it will show up red
                                return;
                            }
                        }
                    }
                } else {
                    if (!haveUrlParams && query) {
                        apiCall += connector + query[0].slice(1);
                        connector = '&';
                    }
                }
                return $http.get(apiCall).then(function (response) {
                    if (response && response.data && response.data.success) {
                        var data = response.data;
                        $scope.report = data.report;
                        // a list of reports shows their titles, which can hold @@client@@ style tokens
                        if (Array.isArray($scope.report) && typeof formsAngular.pseudo === 'function') {
                            $scope.report.forEach(function (row) {
                                if (row && typeof row === 'object') {
                                    Object.keys(row).forEach(function (key) {
                                        if (typeof row[key] === 'string' && row[key].includes('@@')) {
                                            row[key] = withPseudonyms(row[key]);
                                        }
                                    });
                                }
                            });
                        }
                        $scope.reportSchema = data.schema;
                        if (firstTime) {
                            firstTime = false;
                            if (data.schema.columnDefs && data.schema.columnDefs.length > 0) {
                                    for (const colDef of data.schema.columnDefs) {
                                        if (colDef.align) {
                                            var alignClass = 'fng-' + colDef.align;
                                            colDef.cellClass = colDef.cellClass || '';
                                            if (colDef.cellClass.indexOf(alignClass) === -1) {
                                                colDef.cellClass = colDef.cellClass + ' ' + alignClass;
                                            }
                                        }
                                        if (colDef.aggregationTypeStr) {
                                            $scope.gridOptions.showColumnFooter = true;
                                            colDef.aggregationType = uiGridConstants.aggregationTypes[colDef.aggregationTypeStr];
                                            if (!colDef.aggregationType) {
                                                colDef.aggregationType = function() {return eval(colDef.aggregationTypeStr);};
                                            }
                                            colDef.aggregationHideLabel = colDef.aggregationTypeStr === 'sum';
                                            colDef.footerCellFilter = colDef.cellFilter;
                                            colDef.footerCellClass = colDef.cellClass;
                                        }
                                        $scope.gridOptions.columnDefs.push(colDef);
                                        // Remove px from column widths
                                        if (colDef.width && typeof colDef.width === 'string' && colDef.width.indexOf('px') !== -1) {
                                            colDef.width = parseInt(colDef.width.slice(0, -2));
                                        }
                                    }
                            } else {
                                // Need to generate columnDefs from the data, including every field (by default the grid gets upset by records with missing data)
                                var allFields = new Set();
                                data.report.forEach(function(row) {
                                    for (var field in row) {
                                        allFields.add(field);
                                    }
                                });
                                data.schema.columnDefs = Array.from(allFields).map(function(field) {
                                    {
                                        const colDef = { name: field };
                                        $scope.gridOptions.columnDefs.push(colDef);
                                        return colDef;
                                    }
                                });
                            }

                            if (!$scope.paramSchema && data.schema.params && $location.$$search.noinput !== '1') {
                                setupParamsForm(data.schema.params);
                            }

                        }
                        $scope.reportSchema.title = $scope.reportSchema.title || $scope.modelName;
                        substituteParams(withPseudonyms($scope.reportSchema.title), true)
                            .then(function (str) {
                                $scope.titleWithSubstitutions = str;
                            });
                        $scope.gridOptions.enableFiltering = !!$scope.reportSchema.filter;
                        if (navScope && navScope.items) {
                            navScope.items.length = 2;
                            if ($scope.reportSchema.menu) {
                                $scope.reportSchema.menu.forEach(function (m) {
                                    substituteParams(JSON.stringify(m), false).then(function (str) {
                                        navScope.items.push(JSON.parse(str));
                                    });
                                });
                            }
                        }
                    } else {
                        $scope.showError(response.data ? JSON.stringify(response.data.error) : 'The server returned no data', 'Invalid Response Error');
                        $scope.reportSchema.title = 'Error - see console log';
                    }
                }, function (error) {
                    let body, title;
                    if (error.status === 403) {
                        body = 'You do not have permission to run this report (permission to GET all ' + $scope.modelName + ' records is required)';
                        title = 'Permission denied';
                    } else {
                        body = `The server could not process the request<br />Details:<br />${error.data}`;
                        title = 'Error';
                    }
                    $scope.showError(body, title);
                });
            };

            // Let the app get ready first, as forms-angular forms do (an app's pseudo() for @@client@@ style tokens in
            // titles may need the user's organisation, which can still be loading when a report opens in a new window)
            if (typeof formsAngular.beforeProcess === 'function') {
                formsAngular.beforeProcess($scope, function () {
                    $scope.$evalAsync($scope.refreshQuery);
                });
            } else {
                $scope.refreshQuery();
            }
        }

        // Check whether a cell template shows the content (in which case we want to output it) or does something funky
        // (for example displays an image)
        $scope.showsContent = function (template, col) {
            if (/{{[\s]*COL_FIELD[\s]*}}/.test(template.replace(/(<([^>]+)>)/gi, ''))) {
                return true;
            } else if (template.indexOf('ng-bind-html="row.entity.' + col) !== -1) {
                return 'HTML';
            }
        };

        $scope.$on('$locationChangeStart', function () {
            navScope.clearContextMenu();
        });

        // Error handling, stolen quickly from forms-angular record-handler
        $scope.showError = function (error, alertTitle) {
            $scope.alertTitle = alertTitle ? alertTitle : 'Error!';
            if (typeof error === 'string') {
                $scope.errorMessage = error;
            } else if (!error) {
                $scope.errorMessage = `An error occurred - that's all we got.  Sorry.`;
            } else if (error.message && typeof error.message === 'string') {
                $scope.errorMessage = error.message;
            } else if (error.data && error.data.message) {
                $scope.errorMessage = error.data.message;
            } else {
                try {
                    $scope.errorMessage = JSON.stringify(error);
                } catch (e) {
                    $scope.errorMessage = error;
                }
            }
            $scope.errorHideTimer = window.setTimeout(function () {
                $scope.dismissError();
                $scope.$digest();
            }, 3500 + (1000 * ($scope.alertTitle + $scope.errorMessage).length / 50));
            $scope.errorVisible = true;
            window.setTimeout(() => {
                $scope.$digest();
            });
        };

        $scope.clearTimeout = function () {
            if ($scope.errorHideTimer) {
                clearTimeout($scope.errorHideTimer);
                delete $scope.errorHideTimer;
            }
        };

        $scope.dismissError = function () {
            $scope.clearTimeout;
            $scope.errorVisible = false;
            delete $scope.errorMessage;
            delete $scope.alertTitle;
        };

        $scope.stickError = function () {
            clearTimeout($scope.errorHideTimer);
        };

    }]);

'use strict';
var COL_FIELD = /COL_FIELD/g;
formsAngular.directive('ngTotalCell', ['$compile', '$domUtilityService', function ($compile, domUtilityService) {
  var ngTotalCell = {
    scope: false,
    compile: function () {
      return {
        pre: function ($scope, iElement) {
          var html;
          var cellTemplate,
            filterMatch = $scope.col.cellTemplate.match(/{{COL_FIELD \|(.+)}}/);
          if (filterMatch) {
            cellTemplate = $scope.col.cellTemplate.replace('COL_FIELD |' + filterMatch[1], 'getTotalVal("' + $scope.col.field + '","' + filterMatch[1] + '")');
          } else {
            cellTemplate = $scope.col.cellTemplate.replace(COL_FIELD, 'getTotalVal("' + $scope.col.field + '")');
          }

          if ($scope.col.enableCellEdit) {
            html = $scope.col.cellEditTemplate;
            html = html.replace(DISPLAY_CELL_TEMPLATE, cellTemplate);
            html = html.replace(EDITABLE_CELL_TEMPLATE, $scope.col.editableCellTemplate.replace(COL_FIELD, 'row.entity.' + $scope.col.field));
          } else {
            html = cellTemplate;
          }

          var cellElement = $compile(html)($scope);

          if ($scope.enableCellSelection && cellElement[0].className.indexOf('ngSelectionCell') === -1) {
            cellElement[0].setAttribute('tabindex', 0);
            cellElement.addClass('ngCellElement');
          }

          iElement.append(cellElement);
        },
        post: function ($scope, iElement) {
          if ($scope.enableCellSelection) {
            $scope.domAccessProvider.selectionHandlers($scope, iElement);
          }

          $scope.$on('ngGridEventDigestCell', function () {
            domUtilityService.digest($scope);
          });
        }
      };
    }
  };

  return ngTotalCell;
}]);



'use strict';
function ngGridCsvExportPlugin(opts) {
  var self = this;
  self.grid = null;
  self.scope = null;
  self.services = null;

  self.init = function (scope, grid, services) {
    self.grid = grid;
    self.scope = scope;
    self.services = services;
  };

  function downloadFile(fileName, urlData) {

    var aLink = document.createElement('a');
    aLink.download = fileName;
    aLink.href = urlData;

    var event = new MouseEvent('click');
    aLink.dispatchEvent(event);
  }

  self.createCSV = function () {
    downloadFile((self.scope.titleWithSubstitutions || self.scope.reportSchema.title) + '.csv','data:text/csv;charset=UTF-8,' + encodeURIComponent(self.prepareCSV()));
  };

  self.prepareCSV = function () {

    function csvStringify(str, filter) {
      if (str == null) { // we want to catch anything null-ish, hence just == not ===
        return '';
      }
      if (filter) {
        return filter.filter(str, filter.filterParam);
      }
      if (typeof (str) === 'number') {
        return '' + str;
      }
      if (typeof (str) === 'boolean') {
        return (str ? 'TRUE' : 'FALSE');
      }
      if (typeof (str) === 'string') {
        return str.replace(/"/g, '""');
      }
      return JSON.stringify(str).replace(/"/g, '""');
    }

    function swapLastCommaForNewline(str) {
      var newStr = str.substr(0, str.length - 1);
      return newStr + "\n";
    }

    var csvData = '';
    var filters = {};
    angular.forEach(self.grid.columns, function (col) {
      self.scope.extractFilter(col, filters);
      if (col.visible && (col.width === undefined || col.width === '*' || col.width > 0)) {
        if (col.field.indexOf('.') !== -1) {
          console.error(`Cannot export nested fields such as ${col.field}.  Use $project to simplify.`);
        } else {
          if (!col.colDef || !col.colDef.cellTemplate) {
            csvData += '"' + csvStringify(col.displayName) + '",';
            col.doCSVExport = true;
          } else {
            const templateResp = self.scope.showsContent(col.colDef.cellTemplate, col.field);
            // Third party apps can override showContent and return a function
            if (typeof templateResp === 'function') {
              csvData += '"' + csvStringify(col.displayName) + '",';
              col.doCSVExport = templateResp;
            } else if (templateResp === 'HTML') {
              csvData += '"' + csvStringify(col.displayName) + '",';
              col.doCSVExport = function (value) {
                value = value.replace(/<p>/g, '\n\n');
                value = value.replace(/<\/p>/g, '');
                value = value.replace(/<\s?br\s?\/?>/g, '\n');
                value = value.replace(/<[^>]+>/g, '');
                value = value.replaceAll('&nbsp;', ' ').trim();
                value = value.replaceAll('\n\n \n\n', '\n\n');
                value = value.replaceAll('\n\n\n', '\n\n');
                return value;
              };
            } else if (templateResp) {
              csvData += '"' + csvStringify(col.displayName) + '",';
              col.doCSVExport = true;
            } else {
              col.doCSVExport = false;
            }
          }
        }
      }
    });

    csvData = swapLastCommaForNewline(csvData);

    angular.forEach(self.scope.gridApi.core.getVisibleRows(), function (row) {
      if (row.visible) {
        angular.forEach(self.grid.columns, function (col) {
          if (col.doCSVExport) {
            let value = row.entity[col.field];
            if (typeof col.doCSVExport === 'function') {
              value = col.doCSVExport(value, row.entity, col);
            }
            csvData += '"' + csvStringify(value, filters[col.displayName || col.field]) + '",';
          }
        });
        csvData = swapLastCommaForNewline(csvData);
      }
    });

    return csvData;
  };
}

'use strict';
/*
 An early version of this was submitted as a PR to the nggrid project.  This version depends on jspdf having footers
 (which was also submitted as a PR to that project).  If jspdf PR is accepted then we can submit this to nggrid again,
 but that would require putting the totals (ngGridTotalCell.js) into a plugin.
 */

/**
 * FOOTER NO LONGER SUPPORTED
 */

function ngGridPdfExportPlugin(options) {
  var self = this;
  self.grid = null;
  self.scope = null;
  self.services = null;
  self.options = options;

  self.init = function (scope, grid, services) {
    self.grid = grid;
    self.scope = scope;
    self.services = services;

    if (!options.inhibitButton) {
      var fp = grid.$root.find(".ngFooterPanel");
      var pdfDataLinkPrevious = grid.$root.find('.ngFooterPanel .pdf-data-link-span');
      if (pdfDataLinkPrevious != null) {
        pdfDataLinkPrevious.remove();
      }
      var pdfDataLinkHtml = '<button class="pdf-data-link-span">PDF Export</button>';
      fp.append(pdfDataLinkHtml);
      fp.on('click', function () {
        self.createPDF();
      });
    }
  };

  self.createPDF = function () {
    var headerInfo = [],
        footers = [],
        data = [],
        filters = {},
        transformers = {};


    angular.forEach(self.grid.columns, function (col) {
      if (col.visible) {
        if (col.field.indexOf('.') !== -1) {
          console.error(`Cannot export nested fields such as ${col.field}.  Use $project to simplify.`);
        } else {
          if (!col.colDef || !col.colDef.cellTemplate) {
            headerInfo.push({d: col.displayName, f: col.field});
          } else {
            const templateResp = self.scope.showsContent(col.colDef.cellTemplate, col.field);
            if (templateResp === 'HTML') {
              headerInfo.push({d: col.displayName, f: col.field});
              transformers[col.field] = function (value) {
                value = value.replace(/<p>/g, '\n\n');
                value = value.replace(/<\/p>/g, '');
                value = value.replace(/<\s?br\s?\/?>/g, '\n');
                value = value.replace(/<[^>]+>/g, '');
                value = value.replaceAll('&nbsp;', ' ').trim();
                value = value.replaceAll('\n\n \n\n', '\n\n');
                value = value.replaceAll('\n\n\n', '\n\n');
                return value;
              };
            } else if (templateResp) {
              headerInfo.push({d: col.displayName, f: col.field});
            }
          }
        }
      }
      if (col.colDef && col.colDef.totalsRow) {
        footers[col.field] = self.grid.getTotalVal(col.field, col.filter).toString();
      }
      self.scope.extractFilter(col, filters);
    });

    angular.forEach(self.scope.gridApi.core.getVisibleRows(), function (row) {
      var output = [];
      if (row.visible) {
        headerInfo.forEach(function(h) {
          var val = row.entity[h.f];
          if (filters[h.d]) {
            val = filters[h.d].filter(val, filters[h.d].filterParam);
          }
          if (transformers[h.f]) {
            val = transformers[h.f](val);
          }
          if (typeof val === 'string') {
            // chars > 255 cause BOM characters - see https://reallycare.freshdesk.com/a/tickets/2370
            // first replace the predictable chars
            val = val.replace(/\u2019/g,'\'');
            val = val.replace(/\u2018/g,'\'');
            val = val.replace(/\u201c/g,'"');
            val = val.replace(/\u201d/g,'"');

            // Then strip out anything left over 255
            val = val.replace(/[^\x00-\xFF]/g, '');
          }
          output.push(val);
        });
        data.push(output);
      }
    });

    // var doc = new jsPDF('landscape', 'mm', 'a4');
    var doc = new jspdf.jsPDF('landscape', 'mm', 'a4');
    var tableOptions = {
      head: [headerInfo.map(h => h.d)],
      body: data
    };
    // With many columns jspdf-autotable squeezes them so narrow that the header can fill the page, leaving no
    // room for a single line of body text.  It then adds pages forever (Maximum call stack size exceeded).
    // When the columns would be narrower than MIN_COL_WIDTH, give them all that width and spread them across pages.
    var MIN_COL_WIDTH = 25;
    var margin = 40 / doc.internal.scaleFactor;   // autotable's default margin
    var availableWidth = doc.internal.pageSize.getWidth() - 2 * margin;
    if (headerInfo.length * MIN_COL_WIDTH > availableWidth) {
      tableOptions.horizontalPageBreak = true;
      tableOptions.styles = {cellWidth: availableWidth / Math.floor(availableWidth / MIN_COL_WIDTH)};
    }
    doc.autoTable(tableOptions);

    window.open(doc.output('bloburl'));
  };
}


// /** ====================================================================
//  * jsPDF Cell plugin
//  * Copyright (c) 2013 Youssef Beddad, youssef.beddad@gmail.com
//  *               2013 Eduardo Menezes de Morais, eduardo.morais@usp.br
//  *               2013 Lee Driscoll, https://github.com/lsdriscoll
//  *               2014 Juan Pablo Gaviria, https://github.com/juanpgaviria
//  *               2014 James Hall, james@parall.ax
//  *
//  * Permission is hereby granted, free of charge, to any person obtaining
//  * a copy of this software and associated documentation files (the
//  * "Software"), to deal in the Software without restriction, including
//  * without limitation the rights to use, copy, modify, merge, publish,
//  * distribute, sublicense, and/or sell copies of the Software, and to
//  * permit persons to whom the Software is furnished to do so, subject to
//  * the following conditions:
//  *
//  * The above copyright notice and this permission notice shall be
//  * included in all copies or substantial portions of the Software.
//  *
//  * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
//  * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
//  * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//  * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
//  * LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
//  * OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
//  * WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
//  * ====================================================================
//  */
//
// (function (jsPDFAPI) {
//   'use strict';
//   /*jslint browser:true */
//   /*global document: false, jsPDF */
//
//   var fontName,
//     fontSize,
//     fontStyle,
//     padding = 3,
//     margin = 13,
//     headerFunction,
//     lastCellPos = { x: undefined, y: undefined, w: undefined, h: undefined, ln: undefined },
//     pages = 1,
//     setLastCellPosition = function (x, y, w, h, ln) {
//       lastCellPos = { 'x': x, 'y': y, 'w': w, 'h': h, 'ln': ln };
//     },
//     getLastCellPosition = function () {
//       return lastCellPos;
//     };
//
//   jsPDFAPI.setHeaderFunction = function (func) {
//     headerFunction = func;
//   };
//
//   jsPDFAPI.getTextDimensions = function (txt) {
//     fontName = this.internal.getFont().fontName;
//     fontSize = this.table_font_size || this.internal.getFontSize();
//     fontStyle = this.internal.getFont().fontStyle;
//     // 1 pixel = 0.264583 mm and 1 mm = 72/25.4 point
//     var px2pt = 0.264583 * 72 / 25.4,
//       dimensions,
//       text;
//
//     text = document.createElement('font');
//     text.id = "jsPDFCell";
//     text.style.fontStyle = fontStyle;
//     text.style.fontName = fontName;
//     text.style.fontSize = fontSize + 'pt';
//     text.innerText = txt;
//
//     document.body.appendChild(text);
//
//     dimensions = { w: (text.offsetWidth + 1) * px2pt, h: (text.offsetHeight + 1) * px2pt};
//
//     document.body.removeChild(text);
//
//     return dimensions;
//   };
//
//   jsPDFAPI.cellAddPage = function () {
//     this.addPage();
//
//     setLastCellPosition(this.margins.left, this.margins.top, undefined, undefined);
//     //setLastCellPosition(undefined, undefined, undefined, undefined, undefined);
//     pages += 1;
//   };
//
//   jsPDFAPI.cellInitialize = function () {
//     lastCellPos = { x: undefined, y: undefined, w: undefined, h: undefined, ln: undefined };
//     pages = 1;
//   };
//
//   jsPDFAPI.cell = function (x, y, w, h, txt, ln, align) {
//     var curCell = getLastCellPosition();
//
//     // If this is not the first cell, we must change its position
//     if (curCell.ln !== undefined) {
//       if (curCell.ln === ln) {
//         //Same line
//         x = curCell.x + curCell.w;
//         y = curCell.y;
//       } else {
//         //New line
//         if ((curCell.y + curCell.h + h + margin) >= this.internal.pageSize.height - this.margins.bottom) {
//           this.cellAddPage();
//           if (this.printHeaders && this.tableHeaderRow) {
//             this.printHeaderRow(ln, true);
//           }
//         }
//         //We ignore the passed y: the lines may have diferent heights
//         y = (getLastCellPosition().y + getLastCellPosition().h);
//
//       }
//     }
//
//     if (txt[0] !== undefined) {
//       if (this.printingHeaderRow) {
//         this.rect(x, y, w, h, 'FD');
//       } else {
//         this.rect(x, y, w, h);
//       }
//       if (align === 'right') {
//         var textSize;
//         if (txt instanceof Array) {
//           for (var i = 0; i < txt.length; i++) {
//             var currentLine = txt[i];
//             textSize = this.getStringUnitWidth(currentLine) * this.internal.getFontSize() / (72 / 25.6);
//             this.text(currentLine, x + w - textSize - padding, y + this.internal.getLineHeight() * (i + 1));
//           }
//         } else {
//           textSize = this.getStringUnitWidth(txt) * this.internal.getFontSize() / (72 / 25.6);
//           this.text(txt, x + w - textSize - padding, y + this.internal.getLineHeight());
//         }
//       } else {
//         this.text(txt, x + padding, y + this.internal.getLineHeight());
//       }
//     }
//     setLastCellPosition(x, y, w, h, ln);
//     return this;
//   };
//
//   /**
//    * Return an array containing all of the owned keys of an Object
//    * @type {Function}
//    * @return {String[]} of Object keys
//    */
//   jsPDFAPI.getKeys = (typeof Object.keys === 'function')
//     ? function (object) {
//     if (!object) {
//       return [];
//     }
//     return Object.keys(object);
//   }
//     : function (object) {
//     var keys = [],
//       property;
//
//     for (property in object) {
//       if (object.hasOwnProperty(property)) {
//         keys.push(property);
//       }
//     }
//
//     return keys;
//   };
//
//   /**
//    * Return the maximum value from an array
//    * @param array
//    * @param comparisonFn
//    * @returns {*}
//    */
//   jsPDFAPI.arrayMax = function (array, comparisonFn) {
//     var max = array[0],
//       i,
//       ln,
//       item;
//
//     for (i = 0, ln = array.length; i < ln; i += 1) {
//       item = array[i];
//
//       if (comparisonFn) {
//         if (comparisonFn(max, item) === -1) {
//           max = item;
//         }
//       } else {
//         if (item > max) {
//           max = item;
//         }
//       }
//     }
//
//     return max;
//   };
//
//   /**
//    * Create a table from a set of data.
//    * @param {Integer} [x] : left-position for top-left corner of table
//    * @param {Integer} [y] top-position for top-left corner of table
//    * @param {Object[]} [data] As array of objects containing key-value pairs corresponding to a row of data.
//    * @param {Object} [config.headers] String[] Omit or null to auto-generate headers at a performance cost
//    * @param {Object} [config.footers] Object containing key-value pairs.  Omit or null if not required
//    * @param {Object} [config.printHeaders] True to print column headers at the top of every page
//    * @param {Object} [config.autoSize] True to dynamically set the column widths to match the widest cell value
//    * @param {Object} [config.margins] margin values for left, top, bottom, and width
//    * @param {Object} [config.fontSize] Integer fontSize to use (optional)
//    */
//
//   jsPDFAPI.table = function (x, y, data, config) {
//     if (!data) {
//       throw 'No data for PDF table';
//     }
//
//     var headerNames = [],
//       headerPrompts = [],
//       header,
//       i,
//       ln,
//       cln,
//       columnMatrix = {},
//       columnWidths = {},
//       columnData,
//       column,
//       columnMinWidths = [],
//       columnAligns = [],
//       j,
//       tableHeaderConfigs = [],
//       model,
//       jln,
//       func,
//
//     //set up defaults. If a value is provided in config, defaults will be overwritten:
//       autoSize = false,
//       printHeaders = true,
//       fontSize = 12,
//       headers = null,
//       footers = null,
//       margins = {left: 0, top: 0, bottom: 0, width: this.internal.pageSize.width};
//
//     if (config) {
//       //override config defaults if the user has specified non-default behavior:
//       if (config.autoSize === true) {
//         autoSize = true;
//       }
//       if (config.printHeaders === false) {
//         printHeaders = false;
//       }
//       if (config.fontSize) {
//         fontSize = config.fontSize;
//       }
//       if (config.margins) {
//         margins = config.margins;
//       }
//       if (config.headers) {
//         headers = config.headers;
//       }
//       if (config.footers) {
//         footers = config.footers;
//       }
//     }
//
//     /**
//      * @property {Number} lnMod
//      * Keep track of the current line number modifier used when creating cells
//      */
//     this.lnMod = 0;
//     lastCellPos = { x: undefined, y: undefined, w: undefined, h: undefined, ln: undefined },
//       pages = 1;
//
//     this.printHeaders = printHeaders;
//     this.margins = margins;
//     this.setFontSize(fontSize);
//     this.table_font_size = fontSize;
//
//     // Set header values
//     if (headers === undefined || (headers === null)) {
//       // No headers defined so we derive from data
//       headerNames = this.getKeys(data[0]);
//
//     } else if (headers[0] && (typeof headers[0] !== 'string')) {
// //            var px2pt = 0.264583 * 72 / 25.4;
//       var constant = 1.5; // arrived at by trial and error
//
//       // Split header configs into names and prompts
//       for (i = 0, ln = headers.length; i < ln; i += 1) {
//         header = headers[i];
//         headerNames.push(header.name);
//         headerPrompts.push(header.prompt);
//         columnWidths[header.name] = header.width * constant;
//         columnAligns[header.name] = header.align;
//       }
//
//     } else {
//       headerNames = headers;
//     }
//     if (autoSize) {
//       // Create a matrix of columns e.g., {column_title: [row1_Record, row2_Record]}
//       func = function (rec) {
//         return rec[header];
//       };
//
//       for (i = 0, ln = headerNames.length; i < ln; i += 1) {
//         header = headerNames[i];
//
//         columnMatrix[header] = data.map(
//           func
//         );
//
//         // get header width
//         columnMinWidths.push(this.getTextDimensions(headerPrompts[i] || header).w);
//         column = columnMatrix[header];
//
//         // get cell widths
//         for (j = 0, cln = column.length; j < cln; j += 1) {
//           columnData = column[j];
//           columnMinWidths.push(this.getTextDimensions(columnData).w);
//         }
//
//         // get footer width
//         if (footers) {
//           columnMinWidths.push(this.getTextDimensions(footers[i]).w);
//         }
//
//         // get final column width
//         columnWidths[header] = jsPDFAPI.arrayMax(columnMinWidths);
//       }
//     }
//
//     // -- Construct the table
//
//     if (printHeaders) {
//       var lineHeight = this.calculateLineHeight(headerNames, columnWidths, headerPrompts.length ? headerPrompts : headerNames);
//
//       // Construct the header row
//       for (i = 0, ln = headerNames.length; i < ln; i += 1) {
//         header = headerNames[i];
//         tableHeaderConfigs.push([x, y, columnWidths[header], lineHeight, String(headerPrompts.length ? headerPrompts[i] : header), 0, columnAligns[header]]);
//       }
//
//       // Store the table header config
//       this.setTableHeaderRow(tableHeaderConfigs);
//
//       // Print the header for the start of the table
//       this.printHeaderRow(1, false);
//     }
//
//     // Construct the data rows
//     for (i = 0, ln = data.length; i < ln; i += 1) {
//       var lineHeight;
//       model = data[i];
//       lineHeight = this.calculateLineHeight(headerNames, columnWidths, model);
//
//       for (j = 0, jln = headerNames.length; j < jln; j += 1) {
//         header = headerNames[j];
//         this.cell(x, y, columnWidths[header], lineHeight, model[header], i + 2, columnAligns[header]);
//       }
//     }
//
//     if (footers) {
//       // Construct the header row
//       for (var fi = 0; fi < headerNames.length; fi++) {
//         header = headerNames[fi];
//         tableHeaderConfigs[fi][4] = footers[header] || ' ';
//       }
//
//       // Print the header for the start of the table
//       this.printHeaderRow(i + 2, false);
//     }
//     this.table_x = x;
//     this.table_y = y;
//     return this;
//   };
//   /**
//    * Calculate the height for containing the highest column
//    * @param {String[]} headerNames is the header, used as keys to the data
//    * @param {Integer[]} columnWidths is size of each column
//    * @param {Object[]} model is the line of data we want to calculate the height of
//    */
//   jsPDFAPI.calculateLineHeight = function (headerNames, columnWidths, model) {
//     var header, lineHeight = 0;
//     for (var j = 0; j < headerNames.length; j++) {
//       header = headerNames[j];
//       model[header] = this.splitTextToSize(String(model[header]), columnWidths[header] - padding);
//       var h = this.internal.getLineHeight() * model[header].length + padding;
//       if (h > lineHeight)
//         lineHeight = h;
//     }
//     return lineHeight;
//   };
//
//   /**
//    * Store the config for outputting a table header
//    * @param {Object[]} config
//    * An array of cell configs that would define a header row: Each config matches the config used by jsPDFAPI.cell
//    * except the ln parameter is excluded
//    */
//   jsPDFAPI.setTableHeaderRow = function (config) {
//     this.tableHeaderRow = config;
//   };
//
//   /**
//    * Output the store header row
//    * @param lineNumber The line number to output the header at
//    */
//   jsPDFAPI.printHeaderRow = function (lineNumber, new_page) {
//     if (!this.tableHeaderRow) {
//       throw 'Property tableHeaderRow does not exist.';
//     }
//
//     var tableHeaderCell,
//       tmpArray,
//       i,
//       ln;
//
//     this.printingHeaderRow = true;
//     if (headerFunction !== undefined) {
//       var position = headerFunction(this, pages);
//       setLastCellPosition(position[0], position[1], position[2], position[3], -1);
//     }
//     this.setFontStyle('bold');
//     var tempHeaderConf = [];
//     for (i = 0, ln = this.tableHeaderRow.length; i < ln; i += 1) {
//       this.setFillColor(200, 200, 200);
//
//       tableHeaderCell = this.tableHeaderRow[i];
//       if (new_page) {
//         tableHeaderCell[1] = this.margins.top;
//         tempHeaderConf.push(tableHeaderCell);
//       }
//       tmpArray = [].concat(tableHeaderCell);
//       tmpArray[5] = lineNumber;
//       this.cell.apply(this, tmpArray);
//     }
//     if (tempHeaderConf.length > 0) {
//       this.setTableHeaderRow(tempHeaderConf);
//     }
//     this.setFontStyle('normal');
//     this.printingHeaderRow = false;
//   };
//
// })(jsPDF.API);
//
