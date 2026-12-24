'use strict';

// TODO: Test that ngGridTotalCell stuff works now it has been moved into plugin

describe('Reports', function () {

  var $httpBackend;

  beforeEach(function () {
    angular.mock.module('formsAngular');
    angular.mock.module(function ($provide) {
      $provide.value('uiGridConstants', {aggregationTypes: {}});
    });
  });

  afterEach(function () {
    $httpBackend.verifyNoOutstandingExpectation();
    $httpBackend.verifyNoOutstandingRequest();
  });

  describe('url handling', function () {

    it('should support report schemas which are fetched from server', function () {
      inject(function (_$httpBackend_, $rootScope, $controller) {
        $httpBackend = _$httpBackend_;
        $httpBackend.whenGET('/api/report/collection/myReport').respond({success: true, schema: {}, report: [
          {'_id': 'F', 'count': 11},
          {'_id': 'M', 'count': 6}
        ]});
        $rootScope.navScope = {clearContextMenu: function () {}};
        var scope = $rootScope.$new();
        var RoutingService = {
          parsePathFunc: function () {
            return function  () {
              return {modelName: 'collection', reportSchemaName: 'myReport'};
            };
          }
        };
        $controller('AnalysisCtrl', {$scope: scope, RoutingService: RoutingService});
        scope.gridOptions.columnDefs = [];    // as ui-grid does
        $httpBackend.flush();
        expect(scope.report.length).toBe(2);
      });
    });

  });

  describe('dates in titles', function () {

    // drill-down links have noinput=1, so there is no parameter form (which would convert the dates itself)
    function titleFor(periodStart, periodFinish, withForm) {
      var scope;
      inject(function (_$httpBackend_, $rootScope, $controller, $location) {
        $httpBackend = _$httpBackend_;
        if (!withForm) {
          $location.search('noinput', '1');
        }
        $httpBackend.whenGET(/^\/api\/report\/collection\/myReport/).respond({success: true, report: [], schema: {
          title: 'Compliance (|periodStart| - |periodFinish|)',
          params: {
            periodStart: {value: periodStart, noInput: true},
            periodFinish: {value: periodFinish, noInput: true}
          }
        }});
        $rootScope.navScope = {clearContextMenu: function () {}};
        scope = $rootScope.$new();
        $controller('AnalysisCtrl', {$scope: scope, RoutingService: {
          parsePathFunc: function () {
            return function () {
              return {modelName: 'collection', reportSchemaName: 'myReport'};
            };
          }
        }});
        scope.gridOptions.columnDefs = [];    // as ui-grid does
        $httpBackend.flush();
      });
      // the title is filled in using native promises, so isn't ready until after they have run
      return new Promise(function (resolve) {
        setTimeout(function () {
          scope.$digest();
          resolve(scope.titleWithSubstitutions);
        });
      });
    }

    // the params as each kind of link gives them, for local times whatever timezone the tests run in
    var start = new Date(2026, 11, 14), finish = new Date(2026, 11, 15), withTime = new Date(2026, 11, 15, 9, 30);

    it('should show UTC dates (from a drill-down link built in a pipeline) for reading', async function () {
      expect(await titleFor(start.toISOString(), finish.toISOString())).toBe('Compliance (14 Dec 2026 - 15 Dec 2026)');
    });

    it('should show the time if it is not midnight', async function () {
      expect(await titleFor(start.toISOString(), withTime.toISOString())).toBe('Compliance (14 Dec 2026 - 15 Dec 2026 09:30)');
    });

    it('should show yyyy-MM-dd HH:mm dates for reading', async function () {
      expect(await titleFor('2026-12-14 00:00', '2026-12-15 09:30')).toBe('Compliance (14 Dec 2026 - 15 Dec 2026 09:30)');
    });

    it('should still show dates with an offset, and plain dates, for reading', async function () {
      expect(await titleFor(start.toISOString().replace('Z', ' 0000'), '2026-12-15')).toBe('Compliance (14 Dec 2026 - 15 Dec 2026)');
    });

    it('should show dates with an offset for reading when there is a parameter form', async function () {
      expect(await titleFor(start.toISOString().replace('Z', ' 0000'), finish.toISOString(), true)).toBe('Compliance (14 Dec 2026 - 15 Dec 2026)');
    });

    it('should leave text that is not a date alone', async function () {
      expect(await titleFor('Week 50', '2026')).toBe('Compliance (Week 50 - 2026)');
    });

  });

});
